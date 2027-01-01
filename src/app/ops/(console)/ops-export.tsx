'use client'

// The "Export Excel" bar on the Bookings, Listings, Users and Payments pages.
//
// The file is fetched and then saved, rather than linked to, so a refusal (an ended
// session, a missing permission, too many rows) shows as a sentence on the page
// instead of navigating the operator to a screen of JSON.
import { useState } from 'react'
import { COLORS } from '../ops-theme'
import { controlStyle, fieldLabel, panelStyle, sessionEnded, solidBtn } from './ops-ui'

export function OpsExport({
  section,
  hint,
  filters,
}: {
  section: 'bookings' | 'listings' | 'users' | 'payments'
  /** What the dates apply to, and anything else the file will or won't hold. */
  hint: string
  /** The page's own filters, sent along so the file matches the list. */
  filters?: Record<string, string>
}) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/local/admin/export/${section}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...filters, from, to }),
      })
      if (res.status === 401) return sessionEnded()
      if (res.status === 403) return setError('Your account does not have permission to export this.')
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        return setError(body?.error ?? 'Could not build the export. Please retry.')
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1]
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = name ?? `quickin-${section}.xlsx`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ ...panelStyle, padding: '14px 18px' }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label>
          <span style={fieldLabel}>From</span>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} style={controlStyle} />
        </label>
        <label>
          <span style={fieldLabel}>To</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} style={controlStyle} />
        </label>
        <button type="button" onClick={download} disabled={busy} style={{ ...solidBtn, opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Preparing…' : 'Export Excel'}
        </button>
        <span style={{ flex: '1 1 240px', fontSize: 12, color: COLORS.muted, lineHeight: 1.5 }}>{hint}</span>
      </div>
      {error ? (
        <p role="alert" style={{ margin: '10px 0 0', fontSize: 13, fontWeight: 700, color: COLORS.red }}>{error}</p>
      ) : null}
    </div>
  )
}
