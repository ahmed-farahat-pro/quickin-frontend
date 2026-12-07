'use client'

// Typed areas: the AREA names hosts type under "Other" in Add Listing (the area
// select's last option — see src/lib/area-choice.ts). Each one joins the explore
// rail once it has a published listing. From here staff can HIDE one (it leaves
// the rail; its listings stay live under the catch-all "Other" entry) or MERGE it
// into another area to fix a typo ('Sewa' → 'Siwa'). A merge moves the listings
// and keeps the old spelling as an alias, so the next host who types it lands on
// the right area; "Undo alias" forgets that (the listings are not moved back).
//
// Backend: GET/POST /api/local/admin/areas, permission module `resorts`.
import { useCallback, useState } from 'react'
import { COLORS } from '../../ops-theme'
import { Empty, adminGet, adminSend, controlStyle, ghostBtn, numTd, panelStyle, solidBtn, td, th } from '../ops-ui'

type Area = {
  key: string
  name: string
  spellings: string[]
  published: number
  total: number
  status: 'visible' | 'hidden'
}
type Merge = { key: string; merge_into: string; updated_at: string }
export type AreasPayload = { areas: Area[]; merges: Merge[]; regions: string[]; migrated: boolean }

const h2: React.CSSProperties = { margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: COLORS.burgundy }
const sub: React.CSSProperties = { margin: '0 0 12px', fontSize: 12, color: COLORS.muted, lineHeight: 1.6 }

function badge(status: Area['status']): React.CSSProperties {
  const visible = status === 'visible'
  return {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    color: visible ? COLORS.green : COLORS.muted,
    background: visible ? 'rgba(46,125,91,0.1)' : COLORS.tan,
  }
}

/** `initial` is the server-rendered GET (null when it failed to load). */
export function OpsAreas({ initial }: { initial: AreasPayload | null }) {
  const [data, setData] = useState<AreasPayload | null>(initial)
  const [loadFailed, setLoadFailed] = useState(initial === null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  /** The row whose "Merge into…" is open, and the target picked for it. */
  const [merging, setMerging] = useState<{ key: string; into: string } | null>(null)

  const load = useCallback(async () => {
    const res = await adminGet<AreasPayload>('areas')
    if (res === 'forbidden') {
      setError('Your account does not have the Resorts module.')
      return
    }
    if (!res) {
      setLoadFailed(true)
      return
    }
    setLoadFailed(false)
    setData({
      areas: res.areas ?? [],
      merges: res.merges ?? [],
      regions: res.regions ?? [],
      migrated: res.migrated !== false,
    })
  }, [])

  const send = async (body: Record<string, string>, ok: (d: { moved?: number; into?: string }) => string) => {
    setBusy(true)
    setError(null)
    const res = await adminSend<{ ok: boolean; moved?: number; into?: string }>('areas', 'POST', body)
    setBusy(false)
    const d = res.data as { error?: string; code?: string; moved?: number; into?: string }
    if (!res.ok) {
      setError(
        d?.code === 'notMigrated'
          ? 'The area table is missing — run scripts/migrate-areas.mjs on the database first.'
          : d?.error ?? 'That did not work'
      )
      return false
    }
    await load()
    setFlash(ok(d))
    setTimeout(() => setFlash(null), 5000)
    return true
  }

  const areas = data?.areas ?? []
  const merges = data?.merges ?? []
  const migrated = data?.migrated ?? true

  return (
    <div style={{ ...panelStyle, marginTop: 14 }}>
      <h2 style={h2}>
        Typed areas {areas.length > 0 && <span style={{ color: COLORS.muted }}>({areas.length})</span>}
      </h2>
      <p style={sub}>
        Areas hosts typed under <strong>Other</strong> in the area picker. Each joins the explore rail
        once it has a published listing. <strong>Hide</strong> takes it off the rail (its listings stay
        live under the catch-all Other entry). <strong>Merge</strong> fixes a typo: the listings move and
        the old spelling is remembered, so the next host who types it lands on the right area.
      </p>

      {!migrated && (
        <div style={{ marginBottom: 12, padding: '10px 12px', background: COLORS.tan, borderRadius: 12, fontSize: 12.5, color: COLORS.ink }}>
          <strong>Not migrated yet.</strong> Hide and merge need the <code>area_overrides</code> table: run{' '}
          <code>scripts/migrate-areas.mjs</code> (quickin-backend) against the database first. Typed areas
          already show on the rail without it.
        </div>
      )}
      {flash && <div style={{ marginBottom: 10, color: COLORS.green, fontSize: 13, fontWeight: 700 }}>{flash}</div>}
      {error && <div style={{ marginBottom: 10, color: COLORS.red, fontSize: 13, fontWeight: 700 }}>{error}</div>}

      {data === null ? (
        <div style={{ fontSize: 12.5, color: COLORS.muted }}>
          {loadFailed ? 'Could not load typed areas. Reload the page to try again.' : 'Loading typed areas…'}
        </div>
      ) : areas.length === 0 ? (
        <Empty inset tone="clear" title="No typed areas" body="Areas hosts type under Other in the area picker show here." />
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
            <thead>
              <tr>
                <th style={th}>Area</th>
                <th style={th}>Spellings</th>
                <th style={{ ...th, textAlign: 'right' }}>Published</th>
                <th style={{ ...th, textAlign: 'right' }}>Total</th>
                <th style={th}>Status</th>
                <th style={{ ...th, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {areas.map((a) => {
                const open = merging?.key === a.key
                const pick = open ? merging.into : ''
                // Targets: the 12 curated regions, then every OTHER visible typed area.
                const targets = [
                  ...(data.regions ?? []),
                  ...areas.filter((o) => o.key !== a.key && o.status === 'visible').map((o) => o.name),
                ]
                return (
                  <tr key={a.key}>
                    <td style={{ ...td, fontWeight: 700 }}>{a.name}</td>
                    <td style={{ ...td, color: COLORS.muted, fontSize: 12 }}>{a.spellings.join(', ') || '—'}</td>
                    <td style={numTd}>{a.published}</td>
                    <td style={numTd}>{a.total}</td>
                    <td style={td}>
                      <span style={badge(a.status)}>{a.status === 'visible' ? 'Visible' : 'Hidden'}</span>
                    </td>
                    <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {open ? (
                        <>
                          <select
                            aria-label={`Merge ${a.name} into`}
                            value={pick}
                            onChange={(e) => setMerging({ key: a.key, into: e.target.value })}
                            disabled={busy}
                            style={controlStyle}
                          >
                            <option value="">Merge into…</option>
                            {targets.map((name) => (
                              <option key={name} value={name}>{name}</option>
                            ))}
                          </select>{' '}
                          <button
                            type="button"
                            disabled={busy || !pick}
                            onClick={async () => {
                              const into = pick
                              if (!window.confirm(`Merge "${a.name}" into "${into}"? Its ${a.total} listing(s) move there, and "${a.name}" becomes an alias.`)) return
                              const done = await send(
                                { action: 'merge', area: a.name, into },
                                (d) => `Merged "${a.name}" into "${d.into ?? into}"${d.moved != null ? ` — ${d.moved} listing(s) moved` : ''}`
                              )
                              if (done) setMerging(null)
                            }}
                            style={{ ...solidBtn, opacity: busy || !pick ? 0.5 : 1 }}
                          >
                            Confirm
                          </button>{' '}
                          <button type="button" disabled={busy} onClick={() => setMerging(null)} style={ghostBtn}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy || !migrated}
                            onClick={() =>
                              void send(
                                { action: a.status === 'visible' ? 'hide' : 'show', area: a.name },
                                () => (a.status === 'visible' ? `"${a.name}" hidden from the rail` : `"${a.name}" is back on the rail`)
                              )
                            }
                            style={{ ...ghostBtn, opacity: busy || !migrated ? 0.5 : 1 }}
                          >
                            {a.status === 'visible' ? 'Hide' : 'Show'}
                          </button>{' '}
                          <button
                            type="button"
                            disabled={busy || !migrated}
                            onClick={() => setMerging({ key: a.key, into: '' })}
                            style={{ ...ghostBtn, opacity: busy || !migrated ? 0.5 : 1 }}
                          >
                            Merge into…
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {merges.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.muted, marginBottom: 6 }}>Merge aliases</div>
          <p style={sub}>
            A host typing one of these spellings is saved under the target instead. Undoing an alias
            only forgets the spelling; listings already moved stay where they are.
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
              <tbody>
                {merges.map((m) => (
                  <tr key={m.key}>
                    <td style={{ ...td, fontWeight: 700 }}>{m.key}</td>
                    <td style={td}>→ {m.merge_into}</td>
                    <td style={{ ...td, color: COLORS.muted, fontSize: 12 }}>
                      {m.updated_at ? new Date(m.updated_at).toLocaleDateString() : ''}
                    </td>
                    <td style={{ ...td, textAlign: 'right', width: 140 }}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void send({ action: 'unalias', area: m.key }, () => `Alias "${m.key}" removed`)}
                        style={ghostBtn}
                      >
                        Undo alias
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
