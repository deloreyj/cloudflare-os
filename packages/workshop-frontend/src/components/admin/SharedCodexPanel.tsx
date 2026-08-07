import { useEffect, useState } from 'react'
import { Button, useKumoToastManager } from '@cloudflare/kumo'
import { ArrowSquareOut, CheckCircle, Copy, Robot } from '@phosphor-icons/react'
import type { RpcStub } from 'capnweb'
import type { AdminApi, SharedCodexStatus } from '@gadgets/workshop-shared/api'
import { copyToClipboard } from '../../clipboard'

interface SharedCodexPanelProps {
  admin: RpcStub<AdminApi>
}

function formatRemaining(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1_000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export default function SharedCodexPanel({ admin }: SharedCodexPanelProps) {
  const { add: addToast } = useKumoToastManager()
  const [status, setStatus] = useState<SharedCodexStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [pollAttempt, setPollAttempt] = useState(0)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    let cancelled = false
    admin.getSharedCodexStatus()
      .then(next => { if (!cancelled) setStatus(next) })
      .catch(err => {
        if (cancelled) return
        const message = err instanceof Error ? err.message : 'Failed to load shared Codex status'
        addToast({ title: message, variant: 'error' })
        setStatus({ state: 'disconnected' })
      })
    return () => { cancelled = true }
  }, [admin, addToast])

  useEffect(() => {
    if (status?.state !== 'authorizing') return
    let cancelled = false
    const remainingMs = Math.max(0, status.expiresAt - Date.now())
    const timer = window.setTimeout(async () => {
      try {
        const next = await admin.pollSharedCodexAuthorization()
        if (!cancelled) setStatus(next)
      } catch (err) {
        if (cancelled) return
        const message = err instanceof Error ? err.message : 'Failed to check Codex authorization'
        addToast({ title: message, variant: 'error' })
        setPollAttempt(attempt => attempt + 1)
      }
    }, Math.min(status.intervalMs, remainingMs))
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [admin, addToast, pollAttempt, status])

  useEffect(() => {
    if (status?.state !== 'authorizing') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [status?.state])

  const startAuthorization = async () => {
    setBusy(true)
    try {
      setStatus(await admin.startSharedCodexAuthorization())
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start Codex authorization'
      addToast({ title: message, variant: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async () => {
    if (status?.state !== 'authorizing') return
    const copied = await copyToClipboard(status.userCode)
    addToast({
      title: copied ? 'Authorization code copied' : 'Could not copy authorization code',
      variant: copied ? 'success' : 'error',
    })
  }

  const disconnect = async () => {
    if (!window.confirm(
      'Disconnect the shared Codex subscription? Codex models will stop working for everyone.',
    )) return

    setBusy(true)
    try {
      await admin.disconnectSharedCodex()
      setStatus({ state: 'disconnected' })
      addToast({ title: 'Codex subscription disconnected', variant: 'success' })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to disconnect Codex'
      addToast({ title: message, variant: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-kumo-elevated border border-kumo-line rounded-xl p-6">
      <div className="flex items-start gap-4">
        <div className="w-9 h-9 rounded-lg flex-shrink-0 flex items-center justify-center bg-kumo-tint">
          <Robot size={18} className="text-kumo-subtle" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold text-kumo-strong">Shared Codex subscription</h2>
          <p className="text-sm text-kumo-subtle mt-0.5">
            Connect one OpenAI Codex subscription for models offered to everyone on this deployment.
          </p>
        </div>
      </div>

      <div className="mt-5 border-t border-kumo-line pt-5">
        {!status && (
          <p className="text-sm text-kumo-subtle">Loading connection status...</p>
        )}

        {status?.state === 'disconnected' && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-kumo-subtle">No Codex subscription is connected.</p>
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              disabled={busy}
              onClick={startAuthorization}
            >
              Connect Codex
            </Button>
          </div>
        )}

        {status?.state === 'authorizing' && (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-kumo-default">Enter this one-time code:</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-lg border border-kumo-line bg-kumo-base px-4 py-2 font-mono text-lg font-semibold tracking-wider text-kumo-strong">
                  {status.userCode}
                </code>
                <Button variant="secondary" size="sm" onClick={copyCode}>
                  <Copy size={14} />
                  Copy code
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <a
                href={status.verificationUri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-kumo-brand hover:underline"
              >
                Open OpenAI authorization
                <ArrowSquareOut size={14} />
              </a>
              <span className="text-xs text-kumo-subtle">
                Waiting for authorization · expires in {formatRemaining(status.expiresAt - now)}
              </span>
            </div>
          </div>
        )}

        {status?.state === 'connected' && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-sm text-kumo-default">
              <CheckCircle size={18} weight="fill" className="text-kumo-success" />
              <span>Codex is connected. Tokens refresh automatically.</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              disabled={busy}
              onClick={disconnect}
            >
              Disconnect
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
