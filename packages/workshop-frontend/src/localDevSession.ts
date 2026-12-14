import { RpcTarget, type RpcStub } from 'capnweb'
import {
  MAX_READ_FILES_PER_CALL,
  type Overseer,
  type TreeNode,
  type WorkpieceSummary,
  type WorkpiecesSubscriber,
  type ConsoleLogEvent,
  type ConsoleLogSubscriber,
} from '@gadgets/workshop-shared/api'

export type LocalDevFileMap = Record<string, string>

const LOCAL_DEV_MESSAGE_CHUNK_SIZE = 64 * 1024

export function sendLocalDevFileMap(
  send: (message: unknown) => void,
  type: 'ready' | 'remoteFiles',
  metadata: Record<string, unknown>,
  files: LocalDevFileMap,
) {
  send({ type: 'filesStart', transferType: type, ...metadata })
  for (const [name, content] of Object.entries(files)) {
    for (let offset = 0; offset < content.length; offset += LOCAL_DEV_MESSAGE_CHUNK_SIZE) {
      send({ type: 'fileChunk', name, content: content.slice(offset, offset + LOCAL_DEV_MESSAGE_CHUNK_SIZE) })
    }
    if (content.length === 0) send({ type: 'fileChunk', name, content: '' })
  }
  send({ type: 'filesEnd' })
}

export class LocalDevFileReceiver {
  private files: LocalDevFileMap | null = null

  receive(message: any): LocalDevFileMap | null {
    if (message.type === 'replaceFiles' && message.files && typeof message.files === 'object') {
      return message.files as LocalDevFileMap
    }
    if (message.type === 'replaceFilesStart') {
      this.files = {}
    } else if (message.type === 'replaceFileChunk' && this.files && typeof message.name === 'string' && typeof message.content === 'string') {
      this.files[message.name] = (this.files[message.name] ?? '') + message.content
    } else if (message.type === 'replaceFilesEnd' && this.files) {
      const files = this.files
      this.files = null
      return files
    }
    return null
  }
}

export function localDevCallbackUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    const isLoopback = url.protocol === 'ws:' &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
    const isQuickTunnel = url.protocol === 'wss:' &&
      /^[a-z0-9-]+\.trycloudflare\.com$/i.test(url.hostname) && url.port === ''
    if ((!isLoopback && !isQuickTunnel) || url.username || url.password) {
      return null
    }
    if (!url.searchParams.get('nonce')) return null
    return url.toString()
  } catch {
    return null
  }
}

type LocalDevCodeReader = Pick<RpcStub<Overseer>, 'listTree' | 'readFilesAtCommit' | 'readBlob'>

function treeFilePaths(nodes: TreeNode[], prefix = ''): string[] {
  return nodes.flatMap(node => node.kind === 'dir'
    ? treeFilePaths(node.children, `${prefix}${node.name}/`)
    : node.kind === 'file' || node.kind === 'executable' ? [`${prefix}${node.name}`] : [])
}

async function readBlobText(reader: LocalDevCodeReader, oid: string): Promise<string> {
  const stream = (await reader.readBlob(oid)).getReader()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await stream.read()
    if (done) return text + decoder.decode()
    text += decoder.decode(value, { stream: true })
  }
}

/** Read every regular file at a commit, as the local `gadget dev` mirror expects. */
export async function readLocalDevFilesAtCommit(
  reader: LocalDevCodeReader, commitId: string,
): Promise<LocalDevFileMap> {
  const files: LocalDevFileMap = {}
  let remaining = treeFilePaths(await reader.listTree(commitId))
  while (remaining.length) {
    const batch = remaining.slice(0, MAX_READ_FILES_PER_CALL)
    const answered = new Set<string>()
    for (const [path, file] of await reader.readFilesAtCommit(commitId, batch)) {
      answered.add(path)
      if (file.kind === 'text') files[path] = file.text
      else if (file.kind === 'blob') files[path] = await readBlobText(reader, file.blob.oid)
    }
    // The server omits paths past its response budget; ask for those again.
    remaining = [...batch.filter(path => !answered.has(path)), ...remaining.slice(batch.length)]
  }
  return files
}

/** Track Git heads and publish local files through a dedicated human-only chat. */
export async function connectLocalDevCode(
  overseer: Pick<RpcStub<Overseer>,
    'subscribeToWorkpieces' | 'listTree' | 'readFilesAtCommit' | 'readBlob' | 'newChat' | 'listChats' | 'submitCodeChange' | 'mergeChanges'>,
  gadgetId: number,
  onFiles: (files: LocalDevFileMap, initial: boolean) => void,
  onError: (error: unknown) => void,
) {
  let disposed = false
  let failed = false
  let head: string | undefined
  let files: LocalDevFileMap = {}
  let chatId: number | undefined
  let pending = Promise.resolve()
  let ready = false
  let resolveReady!: () => void
  let rejectReady!: (error: unknown) => void
  const initialized = new Promise<void>((resolve, reject) => {
    resolveReady = resolve
    rejectReady = reject
  })
  const fail = (error: unknown) => {
    failed = true
    rejectReady(error)
    if (!disposed) onError(error)
  }
  class Subscriber extends RpcTarget implements WorkpiecesSubscriber {
    entry(summary: WorkpieceSummary) {
      if (summary.id !== gadgetId || summary.type !== 'gadget' || !summary.commitId) return
      const commitId = summary.commitId
      pending = pending.then(async () => {
        if (disposed || head === commitId) return
        const result = await readLocalDevFilesAtCommit(overseer, commitId)
        if (disposed) return
        files = result
        head = commitId
        onFiles(files, !ready)
        ready = true
      }).catch(fail)
    }
    removed(id: number) {
      if (id === gadgetId) fail(new Error('The linked Gadget was removed.'))
    }
    ready() {
      pending = pending.then(() => {
        if (!ready) throw new Error('The linked Gadget has no committed code.')
        resolveReady()
      }).catch(fail)
    }
  }
  const subscriber = new Subscriber()
  const subscription = overseer.subscribeToWorkpieces(subscriber)
  subscription.catch(fail)
  try {
    await initialized
  } catch (error) {
    subscription[Symbol.dispose]()
    throw error
  }
  return {
    replaceFiles(nextFiles: LocalDevFileMap) {
      const operation = pending.then(async () => {
        if (disposed || failed || !head) throw new Error('Reconnect the local Gadget session before sending files.')
        const changes: [string, import('@gadgets/workshop-shared/code-change').FileChange][] = []
        for (const name of Object.keys(files)) {
          if (!Object.hasOwn(nextFiles, name)) changes.push([name, { remove: true }])
        }
        for (const [name, content] of Object.entries(nextFiles)) {
          if (!Object.hasOwn(files, name) || files[name] !== content) changes.push([name, { set: content }])
        }
        if (!changes.length) return
        const baseCommit = head
        chatId ??= await overseer.newChat('Local Gadget development', null, 'review')
        const chat = (await overseer.listChats()).find(entry => entry.id === chatId)
        if (!chat) throw new Error('Local development chat is unavailable.')
        await overseer.submitCodeChange(chatId, {
          generation: chat.codeBase?.generation ?? 0,
          revision: chat.codeBase?.revision ?? 0,
          clientId: crypto.randomUUID(),
          seq: 1,
          pins: [{ gadgetId, baseCommit }],
          change: { [gadgetId]: changes },
        })
        const result = await overseer.mergeChanges(chatId)
        if (result.outcome !== 'merged') {
          throw new Error('The Gadget changed in Workshop. Review the local development chat before reconnecting.')
        }
        files = { ...nextFiles }
      })
      // An uncertain write must not be recomposed or accepted again automatically. Keep the chat
      // for review and stop this session; a reconnect fetches fresh committed state.
      pending = operation.catch(fail)
      return operation
    },
    [Symbol.dispose]() {
      disposed = true
      subscription[Symbol.dispose]()
    },
  }
}

export class LocalDevLogSubscriber extends RpcTarget implements ConsoleLogSubscriber {
  constructor(private deliver: (event: ConsoleLogEvent) => void) {
    super()
  }

  async event(_chatId: number | null, logs: ConsoleLogEvent[]) {
    for (const log of logs) this.deliver(log)
  }
}
