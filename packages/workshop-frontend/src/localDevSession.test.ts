import { describe, expect, it } from 'vitest'
import { localDevCallbackUrl } from './localDevSession'

describe('localDevCallbackUrl', () => {
  it('accepts nonce-protected loopback WebSockets', () => {
    expect(localDevCallbackUrl('ws://127.0.0.1:8787/?nonce=test')).toBe(
      'ws://127.0.0.1:8787/?nonce=test',
    )
    expect(localDevCallbackUrl('ws://localhost:8787/?nonce=test')).toBe(
      'ws://localhost:8787/?nonce=test',
    )
  })

  it('accepts secure Cloudflare Quick Tunnel callbacks', () => {
    expect(localDevCallbackUrl('wss://bright-example.trycloudflare.com/?nonce=test')).toBe(
      'wss://bright-example.trycloudflare.com/?nonce=test',
    )
  })

  it.each([
    'wss://example.com/?nonce=test',
    'ws://remote.example/?nonce=test',
    'wss://trycloudflare.com/?nonce=test',
    'wss://bright-example.trycloudflare.com:8443/?nonce=test',
    'wss://user:password@bright-example.trycloudflare.com/?nonce=test',
    'wss://bright-example.trycloudflare.com/',
  ])('rejects unsafe callback %s', callback => {
    expect(localDevCallbackUrl(callback)).toBeNull()
  })
})

import { RpcStub, RpcTarget } from 'capnweb'
import type { AiChatMetadata, CodeChangeSubmission, FileAtCommit, SlashCommandRequest, TreeNode, WorkpiecesSubscriber } from '@gadgets/workshop-shared/api'
import { connectLocalDevCode } from './localDevSession'

class LocalDevTestOverseer extends RpcTarget {
  submissions: CodeChangeSubmission[] = []
  outcome: 'merged' | 'stale' = 'merged'
  rejected = false
  disposed = false
  model: string | null | undefined
  subscriber?: RpcStub<WorkpiecesSubscriber>
  async subscribeToWorkpieces(subscriber: RpcStub<WorkpiecesSubscriber>): Promise<RpcStub<{}>> {
    this.subscriber = subscriber.dup()
    await subscriber.entry({ id: 7, type: 'gadget', title: 'Test', commitId: 'a'.repeat(40) })
    await subscriber.ready()
    const owner = this
    return new RpcStub(new class extends RpcTarget {
      [Symbol.dispose]() {
        owner.disposed = true
        owner.subscriber?.[Symbol.dispose]()
      }
    }())
  }
  async listTree(): Promise<TreeNode[]> {
    return [{ name: 'keep.txt', kind: 'file' }, { name: 'old.txt', kind: 'file' }]
  }
  async readFilesAtCommit(_commit: string, paths: string[]): Promise<[string, FileAtCommit][]> {
    const files: Record<string, string> = { 'old.txt': 'old', 'keep.txt': 'same' }
    return paths.map(path => [path, { kind: 'text', text: files[path] }])
  }
  async readBlob(): Promise<ReadableStream<Uint8Array>> {
    throw new Error('no blobs in this fixture')
  }
  async newChat(_message: string | SlashCommandRequest, model: string | null) {
    this.model = model
    return 1
  }
  async listChats(): Promise<AiChatMetadata[]> {
    return [{ id: 1, title: 'Local', started: new Date(), lastActive: new Date(), mode: 'review' }]
  }
  async submitCodeChange(_chat: number, submission: CodeChangeSubmission) {
    this.submissions.push(submission)
    if (this.rejected) throw new Error('connection lost')
    return { generation: 0, revision: 1 }
  }
  async mergeChanges() { return { outcome: this.outcome } }
}

describe('local Gadget Git bridge', () => {
  it('pins replacements and deletions to the fetched head and releases the subscription', async () => {
    const target = new LocalDevTestOverseer()
    using overseer = new RpcStub(target)
    const snapshots: Record<string, string>[] = []
    const session = await connectLocalDevCode(overseer, 7, files => snapshots.push(files), () => {})
    await session.replaceFiles({ 'keep.txt': 'same', 'new.txt': 'new' })
    expect(snapshots[0]).toEqual({ 'old.txt': 'old', 'keep.txt': 'same' })
    expect(target.model).toBeNull()
    expect(target.submissions).toHaveLength(1)
    expect(target.submissions[0]).toMatchObject({
      generation: 0, revision: 0, seq: 1,
      pins: [{ gadgetId: 7, baseCommit: 'a'.repeat(40) }],
      change: { 7: [['old.txt', { remove: true }], ['new.txt', { set: 'new' }]] },
    })
    session[Symbol.dispose]()
    await expect.poll(() => target.disposed).toBe(true)
  })

  it('stops after a stale merge instead of overwriting a concurrent Workshop edit', async () => {
    const target = new LocalDevTestOverseer()
    target.outcome = 'stale'
    using overseer = new RpcStub(target)
    using session = await connectLocalDevCode(overseer, 7, () => {}, () => {})
    await expect(session.replaceFiles({ 'new.txt': 'new' })).rejects.toThrow('changed in Workshop')
    await expect(session.replaceFiles({ 'new.txt': 'retry' })).rejects.toThrow('Reconnect')
    expect(target.submissions).toHaveLength(1)
  })

  it('does not recompose an uncertain write under a new client sequence', async () => {
    const target = new LocalDevTestOverseer()
    target.rejected = true
    using overseer = new RpcStub(target)
    using session = await connectLocalDevCode(overseer, 7, () => {}, () => {})
    await expect(session.replaceFiles({ 'new.txt': 'new' })).rejects.toThrow('connection lost')
    await expect(session.replaceFiles({ 'new.txt': 'retry' })).rejects.toThrow('Reconnect')
    expect(target.submissions).toHaveLength(1)
  })
})
