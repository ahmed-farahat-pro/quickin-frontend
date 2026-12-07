// Check-in / check-out times a host sets on a listing — the web twin of
// quickin-backend/src/lib/local/check-times-core.ts (validation) plus the
// display formatting the guest pages use.
//
// Stored and sent as 24-hour "HH:MM" text. Defaults: check-in 14:00, check-out
// 12:00 — the database column defaults, so every listing carries a value.
//
// No relative imports, so `node --test` can load this file directly.

export const DEFAULT_CHECK_IN_TIME = '14:00'
export const DEFAULT_CHECK_OUT_TIME = '12:00'

const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/

/** "HH:MM" (seconds dropped, hour padded), or null when it is not a valid time. */
export function normalizeCheckTime(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const m = TIME_RE.exec(input.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  const sec = m[3] === undefined ? 0 : Number(m[3])
  if (h > 23 || min > 59 || sec > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

/**
 * A stored "HH:MM" in the reader's locale — "2:00 PM" in en-US, "14:00" in
 * fr-FR. `bcp47` is a BCP-47 tag (see localeToBcp47). An unreadable value falls
 * back to the default for that side rather than printing garbage.
 */
export function formatCheckTime(value: string | null | undefined, bcp47: string, fallback: string): string {
  const hhmm = normalizeCheckTime(value ?? '') ?? fallback
  const [h, m] = hhmm.split(':').map(Number)
  // A fixed UTC date with timeZone UTC, so the server's zone can't shift the hour.
  const d = new Date(Date.UTC(2000, 0, 1, h, m))
  try {
    return new Intl.DateTimeFormat(bcp47, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(d)
  } catch {
    return hhmm
  }
}
