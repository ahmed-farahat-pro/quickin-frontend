'use client'

// Calendar sync (iCal) for one listing: the link other sites import from us, and the
// calendars we import from them. The server owns every rule — what a valid link is, how
// many are allowed, when to refresh — and answers each action with the full settings,
// so nothing here is patched locally.

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

const COLORS = {
  burgundy: '#5B0F16', cream: '#F6F1E6', ink: '#2A2220', muted: '#6B6055',
  line: 'rgba(91,15,22,0.12)', danger: '#b3261e', warning: '#8A5A00',
}

interface Feed {
  id: string
  name: string
  site: string
  last_synced_at: string | null
  last_error: string | null
  blocks: number
}

interface Settings {
  export_url: string
  feeds: Feed[]
}

export function CalendarSync({ listingId, onChanged }: {
  listingId: string
  /** Imported nights may have changed; the calendar above should reload. */
  onChanged: () => void
}) {
  const t = useTranslations('hostPage.calendar.sync')
  const locale = useLocale()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [copied, setCopied] = useState(false)
  /** What is waiting for a second click: 'reset', or a feed id. */
  const [confirming, setConfirming] = useState<string | null>(null)

  const describe = useCallback(
    (code: unknown) => (typeof code === 'string' && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.failed')),
    [t]
  )

  /** One request. True when it worked and `settings` now holds the server's answer. */
  const call = useCallback(
    async (init: RequestInit = {}, query = ''): Promise<boolean> => {
      setBusy(true)
      setError(null)
      try {
        const res = await fetch(`/api/local/listings/${listingId}/ical${query}`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          ...init,
        })
        const payload = await res.json().catch(() => ({}))
        if (!res.ok) {
          setError(describe(payload.code))
          return false
        }
        setSettings(payload as Settings)
        return true
      } catch {
        setError(t('errors.failed'))
        return false
      } finally {
        setBusy(false)
      }
    },
    [listingId, describe, t]
  )

  useEffect(() => { void call() }, [call])

  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(id)
  }, [copied])

  const post = (body: object) => call({ method: 'POST', body: JSON.stringify(body) })

  const add = async () => {
    if (await post({ action: 'add', url, name })) {
      setUrl('')
      setName('')
      onChanged()
    }
  }

  const remove = async (id: string) => {
    setConfirming(null)
    if (await call({ method: 'DELETE' }, `?feedId=${encodeURIComponent(id)}`)) onChanged()
  }

  const copy = async () => {
    if (!settings) return
    try {
      await navigator.clipboard.writeText(settings.export_url)
      setCopied(true)
    } catch {
      // Clipboard blocked: the field is selectable, so the host can still copy by hand.
      setError(t('errors.failed'))
    }
  }

  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

  return (
    <section
      aria-labelledby="qk-sync-title"
      style={{ marginTop: 28, padding: 'clamp(16px, 3vw, 22px)', background: '#fff', border: `1px solid ${COLORS.line}`, borderRadius: 16 }}
    >
      <h2 id="qk-sync-title" style={{ margin: '0 0 6px', fontFamily: '"Playfair Display", Georgia, serif', fontSize: 21, color: COLORS.burgundy }}>
        {t('title')}
      </h2>
      <p style={hint}>{t('intro')}</p>

      {error && <p role="alert" style={{ margin: '12px 0 0', fontSize: 13.5, fontWeight: 600, color: COLORS.danger }}>{error}</p>}

      {settings === null ? (
        !busy && <button type="button" className="qkcal-btn" style={{ marginTop: 12 }} onClick={() => void call()}>{t('syncNow')}</button>
      ) : (
        <>
          <h3 style={heading}>{t('exportTitle')}</h3>
          <p style={hint}>{t('exportHint')}</p>
          <div style={row}>
            <input
              readOnly dir="ltr" aria-label={t('exportTitle')} value={settings.export_url}
              className="qkcal-input" style={{ flex: '1 1 260px' }} onFocus={(e) => e.target.select()}
            />
            <button type="button" className="qkcal-btn qkcal-btn-primary" onClick={() => void copy()}>
              {copied ? t('copied') : t('copy')}
            </button>
            <button type="button" className="qkcal-btn" disabled={busy} onClick={() => setConfirming('reset')}>{t('reset')}</button>
          </div>
          {confirming === 'reset' && (
            <Confirm
              text={t('resetConfirm')} yes={t('reset')} no={t('cancel')}
              onYes={() => { setConfirming(null); void post({ action: 'reset' }) }} onNo={() => setConfirming(null)}
            />
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 24 }}>
            <h3 style={{ ...heading, margin: 0 }}>{t('importTitle')}</h3>
            {settings.feeds.length > 0 && (
              <button
                type="button" className="qkcal-btn" disabled={busy}
                onClick={async () => { if (await post({ action: 'sync' })) onChanged() }}
              >
                {busy ? t('working') : t('syncNow')}
              </button>
            )}
          </div>

          {settings.feeds.length === 0 ? (
            <p style={{ ...hint, marginTop: 6 }}>{t('empty')}</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
              {settings.feeds.map((f) => (
                <li key={f.id} style={{ padding: '12px 0', borderTop: `1px solid ${COLORS.line}` }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 15 }}>{f.name}</strong>{' '}
                      <span dir="ltr" style={{ fontSize: 12.5, color: COLORS.muted }}>{f.site}</span>
                      <p style={{ ...hint, fontSize: 12.5 }}>
                        {f.last_synced_at && <>{t('lastSynced', { time: when(f.last_synced_at) })} · </>}
                        {t('blocks', { count: f.blocks })}
                      </p>
                      {f.last_error && <p style={{ ...hint, fontSize: 12.5, color: COLORS.warning }}>{describe(f.last_error)}</p>}
                    </div>
                    <button type="button" className="qkcal-link" disabled={busy} onClick={() => setConfirming(f.id)}>{t('remove')}</button>
                  </div>
                  {confirming === f.id && (
                    <Confirm
                      text={t('removeConfirm', { name: f.name })} yes={t('remove')} no={t('cancel')}
                      onYes={() => void remove(f.id)} onNo={() => setConfirming(null)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          <p style={{ ...hint, marginTop: 14 }}>{t('importHint')}</p>
          <form style={row} onSubmit={(e) => { e.preventDefault(); void add() }}>
            <input
              type="text" inputMode="url" dir="ltr" required autoComplete="off" spellCheck={false}
              aria-label={t('urlLabel')} placeholder="https://…" value={url}
              onChange={(e) => setUrl(e.target.value)} className="qkcal-input" style={{ flex: '2 1 260px' }}
            />
            <input
              type="text" maxLength={40} autoComplete="off" aria-label={t('nameLabel')} placeholder={t('nameLabel')}
              value={name} onChange={(e) => setName(e.target.value)} className="qkcal-input" style={{ flex: '1 1 150px' }}
            />
            <button type="submit" className="qkcal-btn qkcal-btn-primary" disabled={busy || !url.trim()}>
              {busy ? t('working') : t('add')}
            </button>
          </form>
          <p style={{ ...hint, marginTop: 14, fontSize: 12.5 }}>{t('delay')}</p>
        </>
      )}
    </section>
  )
}

const hint = { margin: 0, fontSize: 13.5, lineHeight: 1.55, color: COLORS.muted } as const
const heading = { margin: '20px 0 4px', fontSize: 15.5, fontWeight: 700, color: COLORS.ink } as const
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 } as const

function Confirm({ text, yes, no, onYes, onNo }: { text: string; yes: string; no: string; onYes: () => void; onNo: () => void }) {
  return (
    <div role="group" aria-label={text} style={{ marginTop: 10, padding: 12, borderRadius: 12, background: COLORS.cream }}>
      <p style={{ ...hint, color: COLORS.ink }}>{text}</p>
      <div style={row}>
        <button type="button" className="qkcal-btn qkcal-btn-primary" onClick={onYes}>{yes}</button>
        <button type="button" className="qkcal-btn" onClick={onNo}>{no}</button>
      </div>
    </div>
  )
}
