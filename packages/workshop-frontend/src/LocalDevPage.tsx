import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RpcStub, RpcTarget } from 'capnweb'
import * as Y from 'yjs'
import type {
  ConsoleLogEvent,
  GadgetClient,
  GadgetMetadataWithTimestamps,
  Overseer,
  WorkpieceId,
  WorkpieceSummary,
  WorkpiecesSubscriber,
} from '@gadgets/workshop-shared/api'
import { useAuthenticatedApi } from './AuthContext'
import GadgetUI from './GadgetUI'
import {
  LocalDevCodeSubscriber,
  LocalDevFileReceiver,
  LocalDevLogSubscriber,
  localDevCallbackUrl,
  localDevFilesFromDoc,
  replaceLocalDevFiles,
  sendLocalDevFileMap,
} from './localDevSession'

type Search = {
  callback?: string
  mode?: 'link' | 'dev' | 'pull' | 'push'
  workspace?: string
  gadget?: number
  project?: string
}

class InitialWorkpieces extends RpcTarget implements WorkpiecesSubscriber {
  readonly entries = new Map<WorkpieceId, WorkpieceSummary>()

  constructor(private resolve: (entries: WorkpieceSummary[]) => void) {
    super()
  }

  entry(summary: WorkpieceSummary) {
    this.entries.set(summary.id, summary)
  }

  removed(id: WorkpieceId) {
    this.entries.delete(id)
  }

  ready() {
    this.resolve([...this.entries.values()].filter(entry => entry.chatId === undefined))
  }
}

async function listWorkpieces(overseer: RpcStub<Overseer>): Promise<WorkpieceSummary[]> {
  let resolveEntries!: (entries: WorkpieceSummary[]) => void
  const entries = new Promise<WorkpieceSummary[]>(resolve => { resolveEntries = resolve })
  const subscriber = new InitialWorkpieces(resolveEntries)
  const subscription = await overseer.subscribeToWorkpieces(subscriber)
  try {
    return await entries
  } finally {
    subscription[Symbol.dispose]()
  }
}

export default function LocalDevPage({ search }: { search: Search }) {
  const { authenticatedApi } = useAuthenticatedApi()
  const safeCallback = useMemo(() => localDevCallbackUrl(search.callback), [search.callback])
  const [workspaces, setWorkspaces] = useState<GadgetMetadataWithTimestamps[]>([])
  const [selectedWorkspace, setSelectedWorkspace] = useState(search.workspace ?? '')
  const [workpieces, setWorkpieces] = useState<WorkpieceSummary[]>([])
  const [selectedGadget, setSelectedGadget] = useState<number | null>(
    Number.isInteger(search.gadget) ? search.gadget! : null,
  )
  const [status, setStatus] = useState('Choose a workspace and Gadget to link.')
  const [error, setError] = useState<string | null>(safeCallback ? null : 'Invalid local callback URL.')
  const [connecting, setConnecting] = useState(false)
  const [preview, setPreview] = useState<{ gadget: RpcStub<GadgetClient> } | null>(null)
  const [previewVersion, setPreviewVersion] = useState(0)
  const overseerRef = useRef<RpcStub<Overseer> | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    authenticatedApi.listGadgets().then(setWorkspaces).catch(caught => {
      setError(caught instanceof Error ? caught.message : String(caught))
    })
  }, [authenticatedApi])

  useEffect(() => {
    if (!selectedWorkspace) {
      setWorkpieces([])
      return
    }
    let cancelled = false
    const overseer = authenticatedApi.openGadget(selectedWorkspace)
    overseerRef.current?.[Symbol.dispose]()
    overseerRef.current = overseer
    listWorkpieces(overseer).then(entries => {
      if (!cancelled) setWorkpieces(entries)
    }).catch(caught => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught))
    })
    return () => { cancelled = true }
  }, [authenticatedApi, selectedWorkspace])

  useEffect(() => () => {
    cleanupRef.current?.()
    overseerRef.current?.[Symbol.dispose]()
  }, [])

  const send = useCallback((message: unknown) => {
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }, [])

  const start = async () => {
    const overseer = overseerRef.current
    const summary = workpieces.find(entry => entry.id === selectedGadget)
    const workspace = workspaces.find(entry => entry.id === selectedWorkspace)
    if (!safeCallback || !overseer || !summary?.filesRoot || !workspace) return
    setConnecting(true)
    setError(null)
    setStatus('Connecting to the local CLI…')

    try {
      const socket = new WebSocket(safeCallback)
      socketRef.current = socket
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener('open', () => resolve(), { once: true })
        socket.addEventListener('error', () => reject(new Error('Could not reach the local Gadget CLI.')), { once: true })
      })

      const doc = new Y.Doc()
      let initiallyReady = false
      let updateQueued = Promise.resolve()
      let remoteFilesTimer: ReturnType<typeof setTimeout> | undefined
      const sendFiles = (type: 'ready' | 'remoteFiles') => sendLocalDevFileMap(send, type, {
        workspaceId: workspace.id,
        workspaceTitle: workspace.title,
        gadgetId: summary.id,
        gadgetTitle: summary.title,
      }, localDevFilesFromDoc(doc, summary.filesRoot!))
      const codeSubscriber = new LocalDevCodeSubscriber(
        doc,
        () => {
          initiallyReady = true
          sendFiles('ready')
          setStatus('Connected. Keep this page open while developing.')
        },
        () => {
          if (initiallyReady) {
            if (remoteFilesTimer !== undefined) clearTimeout(remoteFilesTimer)
            remoteFilesTimer = setTimeout(() => sendFiles('remoteFiles'), 75)
            setPreviewVersion(version => version + 1)
          }
        },
      )
      const updateHandler = (update: Uint8Array, origin: unknown) => {
        if (origin !== 'local-dev') return
        updateQueued = updateQueued.catch(() => {}).then(() => overseer.updateCode(update))
      }
      doc.on('updateV2', updateHandler)

      const fileReceiver = new LocalDevFileReceiver()
      socket.addEventListener('message', async event => {
        try {
          const message = JSON.parse(String(event.data))
          const files = fileReceiver.receive(message)
          if (files) {
            replaceLocalDevFiles(doc, summary.filesRoot!, files)
            await updateQueued
            send({ type: 'filesApplied' })
          }
        } catch (caught) {
          send({ type: 'error', message: caught instanceof Error ? caught.message : String(caught) })
        }
      })
      const codeSubscription = await overseer.subscribeToCode(codeSubscriber)

      const deliverLog = (source: 'server' | 'client', log: ConsoleLogEvent) => send({
        type: 'log', source, timestamp: log.timestamp, level: log.level, message: log.message,
      })
      const logSubscriber = new LocalDevLogSubscriber(log => deliverLog('server', log))
      const logSubscription = await overseer.subscribeToConsoleLogs(logSubscriber)
      const gadget = overseer.getGadget(summary.id)
      setPreview({ gadget })

      socket.addEventListener('close', () => setStatus('Local CLI disconnected.'))
      cleanupRef.current = () => {
        if (remoteFilesTimer !== undefined) clearTimeout(remoteFilesTimer)
        doc.off('updateV2', updateHandler)
        codeSubscription[Symbol.dispose]()
        logSubscription[Symbol.dispose]()
        gadget[Symbol.dispose]()
        socket.close()
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      socketRef.current?.close()
    } finally {
      setConnecting(false)
    }
  }

  const createNew = async () => {
    setConnecting(true)
    setError(null)
    try {
      const title = search.project?.trim() || 'Local Gadget'
      const overseer = authenticatedApi.newGadget()
      const metadata = await overseer.getMetadata()
      await overseer.setTitle(title)
      const createdGadget = await overseer.createGadget(title)
      createdGadget[Symbol.dispose]()
      const entries = await listWorkpieces(overseer)
      const created = entries[0]
      if (!created) throw new Error('Workshop did not create the Gadget.')
      setWorkspaces(previous => [{ ...metadata, title, created: new Date(), lastActive: new Date() }, ...previous])
      setSelectedWorkspace(metadata.id)
      setWorkpieces(entries)
      setSelectedGadget(created.id)
      overseerRef.current?.[Symbol.dispose]()
      overseerRef.current = overseer
      setStatus('New Gadget created. Connect when ready.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setConnecting(false)
    }
  }

  if (preview) {
    return (
      <main className="h-full min-h-0 w-full overflow-hidden bg-white">
        <GadgetUI
          gadget={preview.gadget}
          height="100%"
          reloadTrigger={previewVersion}
          onConsoleLog={log => send({
            type: 'log',
            source: 'client',
            timestamp: log.timestamp,
            level: log.level,
            message: log.message,
          })}
        />
      </main>
    )
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10 text-kumo-default">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Local Gadget development</h1>
        <p className="mt-2 text-sm text-kumo-subtle">
          Pair this authenticated browser with the local CLI. Only Gadget files and console logs
          cross the nonce-protected connection. HTTPS Workshops use a temporary Cloudflare Tunnel
          that closes with the CLI session.
        </p>
      </div>

      {error && <div className="rounded-lg border border-kumo-danger/30 bg-kumo-danger-tint p-3 text-sm text-kumo-danger">{error}</div>}

      {!preview && (
        <section className="grid gap-4 rounded-xl border border-kumo-line bg-kumo-elevated p-5 md:grid-cols-[1fr_1fr_auto]">
          <label className="text-sm">
            <span className="mb-2 block font-medium">Workspace</span>
            <select className="w-full rounded-lg border border-kumo-line bg-kumo-base px-3 py-2"
              value={selectedWorkspace}
              onChange={event => { setSelectedWorkspace(event.target.value); setSelectedGadget(null) }}>
              <option value="">Choose a workspace…</option>
              {workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.title}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-2 block font-medium">Gadget</span>
            <select className="w-full rounded-lg border border-kumo-line bg-kumo-base px-3 py-2"
              value={selectedGadget ?? ''}
              disabled={!selectedWorkspace}
              onChange={event => setSelectedGadget(event.target.value === '' ? null : Number(event.target.value))}>
              <option value="">Choose a Gadget…</option>
              {workpieces.filter(entry => entry.filesRoot !== undefined).map(entry =>
                <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </select>
          </label>
          <button className="self-end rounded-lg bg-kumo-brand px-4 py-2 text-sm font-medium text-kumo-inverse disabled:opacity-50"
            disabled={connecting || selectedGadget === null}
            onClick={() => void start()}>
            {connecting ? 'Connecting…' : search.mode === 'dev' ? 'Start dev session' : 'Connect'}
          </button>
          <div className="md:col-span-3 flex items-center gap-3 border-t border-kumo-line pt-4">
            <span className="text-sm text-kumo-subtle">Or start with an empty production-runtime Gadget.</span>
            <button className="rounded-lg border border-kumo-line px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              disabled={connecting} onClick={() => void createNew()}>Create new</button>
          </div>
        </section>
      )}

      <p className="text-sm text-kumo-subtle">{status}</p>

    </main>
  )
}
