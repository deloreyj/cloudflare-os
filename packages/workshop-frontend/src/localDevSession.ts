import { RpcTarget } from 'capnweb'
import * as Y from 'yjs'
import type {
  CodeSubscriber,
  CodeUpdate,
  ConsoleLogEvent,
  ConsoleLogSubscriber,
} from '@gadgets/workshop-shared/api'

export type LocalDevFileMap = Record<string, string>

// Keep individual Yjs updates comfortably below the Workshop's SQLite statement limit. JavaScript
// string chunks can expand when encoded as UTF-8, so use a conservative character count.
const LOCAL_DEV_INSERT_CHUNK_SIZE = 64 * 1024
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

export function localDevFilesFromDoc(doc: Y.Doc, rootName: string): LocalDevFileMap {
  return Object.fromEntries(
    [...doc.getMap<Y.Text>(rootName)].map(([name, text]) => [name, text.toString()]),
  )
}

export function replaceLocalDevFiles(doc: Y.Doc, rootName: string, files: LocalDevFileMap) {
  const root = doc.getMap<Y.Text>(rootName)
  for (const name of root.keys()) {
    if (!(name in files)) doc.transact(() => root.delete(name), 'local-dev')
  }
  for (const [name, content] of Object.entries(files)) {
    let text = root.get(name)
    if (!text) {
      text = new Y.Text()
      const newText = text
      doc.transact(() => {
        root.set(name, newText)
      }, 'local-dev')
    }
    const target = text
    if (target.toString() === content) continue
    if (target.length > 0) doc.transact(() => target.delete(0, target.length), 'local-dev')
    for (let offset = 0; offset < content.length; offset += LOCAL_DEV_INSERT_CHUNK_SIZE) {
      const chunk = content.slice(offset, offset + LOCAL_DEV_INSERT_CHUNK_SIZE)
      doc.transact(() => target.insert(offset, chunk), 'local-dev')
    }
  }
}

export class LocalDevCodeSubscriber extends RpcTarget implements CodeSubscriber {
  constructor(
    private doc: Y.Doc,
    private onReady: () => void,
    private onRemoteUpdate: () => void,
  ) {
    super()
  }

  update(update: CodeUpdate) {
    Y.applyUpdateV2(this.doc, update.update, 'server')
    this.onRemoteUpdate()
  }

  ready() {
    this.onReady()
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
