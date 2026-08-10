import { useCallback, useEffect, useRef } from 'react'
import type { RpcStub } from 'capnweb'
import * as Y from 'yjs'
import type {
  ConsoleLogEvent,
  Overseer,
  WorkpieceSummary,
} from '@gadgets/workshop-shared/api'
import {
  LocalDevCodeSubscriber,
  LocalDevFileReceiver,
  LocalDevLogSubscriber,
  localDevCallbackUrl,
  localDevFilesFromDoc,
  replaceLocalDevFiles,
  sendLocalDevFileMap,
} from './localDevSession'

interface LocalDevSessionOptions {
  callback?: string
  overseer: RpcStub<Overseer> | null
  workspaceId?: string
  workspaceTitle?: string
  workpiece?: WorkpieceSummary
  onCodeUpdate: () => void
}

export function useLocalDevSession({
  callback,
  overseer,
  workspaceId,
  workspaceTitle,
  workpiece,
  onCodeUpdate,
}: LocalDevSessionOptions) {
  const socketRef = useRef<WebSocket | null>(null)
  const onCodeUpdateRef = useRef(onCodeUpdate)
  const workspaceTitleRef = useRef(workspaceTitle)
  const workpieceTitleRef = useRef(workpiece?.title)
  onCodeUpdateRef.current = onCodeUpdate
  workspaceTitleRef.current = workspaceTitle
  workpieceTitleRef.current = workpiece?.title

  useEffect(() => {
    const safeCallback = localDevCallbackUrl(callback)
    if (!safeCallback || !overseer || !workspaceId || !workspaceTitle || !workpiece?.filesRoot) return

    let cancelled = false
    let cleanup: (() => void) | undefined
    const socket = new WebSocket(safeCallback)
    socketRef.current = socket

    const send = (message: unknown) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    }

    const connect = async () => {
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener('open', () => resolve(), { once: true })
        socket.addEventListener('error', () => reject(new Error('Could not reach the local Gadget CLI.')), { once: true })
      })
      if (cancelled) return

      const doc = new Y.Doc()
      let initiallyReady = false
      let updateQueued = Promise.resolve()
      let remoteFilesTimer: ReturnType<typeof setTimeout> | undefined
      const sendFiles = (type: 'ready' | 'remoteFiles') => sendLocalDevFileMap(send, type, {
        workspaceId,
        workspaceTitle: workspaceTitleRef.current,
        gadgetId: workpiece.id,
        gadgetTitle: workpieceTitleRef.current,
      }, localDevFilesFromDoc(doc, workpiece.filesRoot!))
      const codeSubscriber = new LocalDevCodeSubscriber(
        doc,
        () => {
          initiallyReady = true
          sendFiles('ready')
        },
        () => {
          onCodeUpdateRef.current()
          if (initiallyReady) {
            if (remoteFilesTimer !== undefined) clearTimeout(remoteFilesTimer)
            remoteFilesTimer = setTimeout(() => sendFiles('remoteFiles'), 75)
          }
        },
      )
      const updateHandler = (update: Uint8Array, origin: unknown) => {
        if (origin !== 'local-dev') return
        updateQueued = updateQueued.catch(() => {}).then(() => overseer.updateCode(update))
      }
      doc.on('updateV2', updateHandler)

      const fileReceiver = new LocalDevFileReceiver()
      const messageHandler = async (event: MessageEvent) => {
        try {
          const message = JSON.parse(String(event.data))
          const files = fileReceiver.receive(message)
          if (files) {
            replaceLocalDevFiles(doc, workpiece.filesRoot!, files)
            await updateQueued
            send({ type: 'filesApplied' })
          }
        } catch (caught) {
          send({ type: 'error', message: caught instanceof Error ? caught.message : String(caught) })
        }
      }
      socket.addEventListener('message', messageHandler)

      const codeSubscription = await overseer.subscribeToCode(codeSubscriber)
      if (cancelled) {
        codeSubscription[Symbol.dispose]()
        doc.destroy()
        return
      }
      const logSubscriber = new LocalDevLogSubscriber(log => send({
        type: 'log', source: 'server', timestamp: log.timestamp, level: log.level, message: log.message,
      }))
      const logSubscription = await overseer.subscribeToConsoleLogs(logSubscriber)
      if (cancelled) {
        codeSubscription[Symbol.dispose]()
        logSubscription[Symbol.dispose]()
        doc.destroy()
        return
      }

      cleanup = () => {
        if (remoteFilesTimer !== undefined) clearTimeout(remoteFilesTimer)
        socket.removeEventListener('message', messageHandler)
        doc.off('updateV2', updateHandler)
        codeSubscription[Symbol.dispose]()
        logSubscription[Symbol.dispose]()
        doc.destroy()
      }
    }

    void connect().catch(caught => {
      console.error('Local Gadget CLI connection failed:', caught)
      socket.close()
    })

    return () => {
      cancelled = true
      cleanup?.()
      if (socketRef.current === socket) socketRef.current = null
      socket.close()
    }
  }, [callback, overseer, workspaceId, workpiece?.id, workpiece?.filesRoot])

  return useCallback((log: ConsoleLogEvent) => {
    const socket = socketRef.current
    if (socket?.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({
      type: 'log', source: 'client', timestamp: log.timestamp, level: log.level, message: log.message,
    }))
  }, [])
}
