// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

import { act, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RpcStub } from 'capnweb'
import type { AdminApi, SharedCodexStatus } from '@gadgets/workshop-shared/api'

const addToast = vi.fn<(toast: unknown) => void>()
vi.mock('@cloudflare/kumo', () => ({
  Button: ({ children, loading: _loading, variant: _variant, size: _size, ...props }:
    ComponentProps<'button'> & { children: ReactNode; loading?: boolean; variant?: string; size?: string }) => (
    <button type="button" {...props}>{children}</button>
  ),
  useKumoToastManager: () => ({ add: addToast }),
}))

const copyToClipboard = vi.fn<(text: string) => Promise<boolean>>(async () => true)
vi.mock('../../clipboard', () => ({
  copyToClipboard: (text: string) => copyToClipboard(text),
}))

import SharedCodexPanel from './SharedCodexPanel'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const AUTHORIZING: SharedCodexStatus = {
  state: 'authorizing',
  verificationUri: 'https://auth.openai.com/codex/device',
  userCode: 'ABCD-EFGH',
  intervalMs: 1_000,
  expiresAt: Date.now() + 15 * 60_000,
}

type AdminOverrides = {
  status?: SharedCodexStatus
  start?: () => Promise<SharedCodexStatus>
  poll?: () => Promise<SharedCodexStatus>
  disconnect?: () => Promise<void>
}

function fakeAdmin(overrides: AdminOverrides = {}): RpcStub<AdminApi> {
  return {
    getSharedCodexStatus: async () => overrides.status ?? { state: 'disconnected' },
    startSharedCodexAuthorization: overrides.start ?? (async () => AUTHORIZING),
    pollSharedCodexAuthorization: overrides.poll ?? (async () => AUTHORIZING),
    disconnectSharedCodex: overrides.disconnect ?? (async () => {}),
  } as unknown as RpcStub<AdminApi>
}

function button(rendered: HTMLElement, label: string): HTMLButtonElement {
  const found = [...rendered.querySelectorAll('button')]
    .find(candidate => candidate.textContent?.trim() === label)
  if (!found) throw new Error(`No button labelled “${label}”`)
  return found
}

function click(element: Element) {
  return act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

describe('SharedCodexPanel', () => {
  let root: Root | undefined
  let container: HTMLDivElement | undefined

  beforeEach(() => {
    addToast.mockClear()
    copyToClipboard.mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    act(() => root?.unmount())
    container?.remove()
    root = undefined
    container = undefined
  })

  async function render(admin: RpcStub<AdminApi>) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root!.render(<SharedCodexPanel admin={admin} />)
    })
    await act(async () => { await Promise.resolve() })
    return container
  }

  it('starts authorization and presents the device code without exposing credentials', async () => {
    const start = vi.fn<() => Promise<SharedCodexStatus>>(async () => AUTHORIZING)
    const rendered = await render(fakeAdmin({ start }))

    await click(button(rendered, 'Connect Codex'))

    expect(start).toHaveBeenCalledOnce()
    expect(rendered.textContent).toContain('ABCD-EFGH')
    expect(rendered.querySelector<HTMLAnchorElement>('a')?.href)
      .toBe('https://auth.openai.com/codex/device')

    await click(button(rendered, 'Copy code'))
    expect(copyToClipboard).toHaveBeenCalledWith('ABCD-EFGH')
  })

  it('polls an in-progress authorization until the subscription connects', async () => {
    vi.useFakeTimers()
    const poll = vi.fn<() => Promise<SharedCodexStatus>>(async () => ({
      state: 'connected',
      expiresAt: Date.now() + 60 * 60_000,
    }))
    const rendered = await render(fakeAdmin({ status: AUTHORIZING, poll }))

    expect(poll).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTHORIZING.intervalMs) })

    expect(poll).toHaveBeenCalledOnce()
    expect(rendered.textContent).toContain('Codex is connected')
  })

  it('disconnects the shared subscription only after confirmation', async () => {
    const disconnect = vi.fn<() => Promise<void>>(async () => {})
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const rendered = await render(fakeAdmin({
      status: { state: 'connected', expiresAt: Date.now() + 60 * 60_000 },
      disconnect,
    }))

    await click(button(rendered, 'Disconnect'))

    expect(confirm).toHaveBeenCalledOnce()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(rendered.textContent).toContain('No Codex subscription is connected')
  })
})
