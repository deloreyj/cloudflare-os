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
