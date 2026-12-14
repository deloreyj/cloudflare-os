import { useCallback, useEffect, useRef } from 'react'
import type { RpcStub } from 'capnweb'
import type {
  ConsoleLogEvent,
  Overseer,
  WorkpieceSummary,
} from '@gadgets/workshop-shared/api'
import {
  connectLocalDevCode,
  LocalDevFileReceiver,
  LocalDevLogSubscriber,
  localDevCallbackUrl,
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
    if (!safeCallback || !overseer || !workspaceId || !workspaceTitle || workpiece?.type !== 'gadget' || !workpiece.commitId) return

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

      const code = await connectLocalDevCode(overseer, workpiece.id, (files, initial) => {
        if (cancelled) return
        sendLocalDevFileMap(send, initial ? 'ready' : 'remoteFiles', {
          workspaceId,
          workspaceTitle: workspaceTitleRef.current,
          gadgetId: workpiece.id,
          gadgetTitle: workpieceTitleRef.current,
        }, files)
        onCodeUpdateRef.current()
      }, caught => {
        send({ type: 'error', message: caught instanceof Error ? caught.message : String(caught) })
      })
      if (cancelled) {
        code[Symbol.dispose]()
        return
      }
      const fileReceiver = new LocalDevFileReceiver()
      const messageHandler = async (event: MessageEvent) => {
        try {
          const files = fileReceiver.receive(JSON.parse(String(event.data)))
          if (files) {
            await code.replaceFiles(files)
            send({ type: 'filesApplied' })
          }
        } catch (caught) {
          send({ type: 'error', message: caught instanceof Error ? caught.message : String(caught) })
        }
      }
      socket.addEventListener('message', messageHandler)
      cleanup = () => {
        socket.removeEventListener('message', messageHandler)
        code[Symbol.dispose]()
      }
      const logSubscriber = new LocalDevLogSubscriber(log => send({
        type: 'log', source: 'server', timestamp: log.timestamp, level: log.level, message: log.message,
      }))
      const logSubscription = await overseer.subscribeToConsoleLogs(logSubscriber)
      if (cancelled) {
        cleanup?.()
        logSubscription[Symbol.dispose]()
        return
      }

      const cleanupCode = cleanup
      cleanup = () => {
        cleanupCode()
        logSubscription[Symbol.dispose]()
      }
    }

    void connect().catch(caught => {
      console.error('Local Gadget CLI connection failed:', caught)
      cleanup?.()
      socket.close()
    })

    return () => {
      cancelled = true
      cleanup?.()
      if (socketRef.current === socket) socketRef.current = null
      socket.close()
    }
  }, [callback, overseer, workspaceId, workpiece?.id])

  return useCallback((log: ConsoleLogEvent) => {
    const socket = socketRef.current
    if (socket?.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({
      type: 'log', source: 'client', timestamp: log.timestamp, level: log.level, message: log.message,
    }))
  }, [])
}
