'use client'

// "Complete your profile" — the blocking step for an account (usually one created
// before the 2026-11-13 signup rules) that is missing mandatory information:
// full name, phone, an ID document, and — approved hosts only — a payout
// destination. Only the MISSING fields are shown; the backend ignores the rest.
//
//   POST /api/local/account/profile-completion
//        { full_name?, phone?, doc_type?, id_number?, id_front?, id_back?, payout? }
//     → 200 the new state | 400 { error, fields } | 409 nothing owed
//
// The IdentityGate keeps sending the user here until `profile_complete` is true,
// except to their trips / payments / host reservations (work already in flight).
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  EMPTY_IDENTITY,
  IdentityFields,
  identityPayload,
  useIdentityValidation,
  type IdentityErrors,
  type IdentityValues,
} from '@/components/features/auth/identity-fields'
import { loadMe } from '@/components/features/auth/identity-gate'
import { DestinationStep } from '@/components/features/auth/signup-role-steps'
import { draftFromView, type PayoutDraft } from '@/app/account/payout-method-card'
import { isDestinationBlank } from '@/lib/local/signup-role-ui-core'
import {
  COMPLETE_ACCOUNT_PATH,
  needsAccountCompletion,
  needsProfileCompletion,
  profileMissing,
  type ProfileField,
} from '@/lib/local/signup-identity-ui-core'

const C = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  ink: '#2A2220',
  muted: '#6B6055',
}
const FONT = '"DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif'

const inputStyle = (invalid: boolean): React.CSSProperties => ({
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: FONT,
  fontSize: 15,
  color: C.ink,
  background: '#fff',
  border: `1px solid ${invalid ? C.burgundy : 'rgba(42,34,32,0.14)'}`,
  borderRadius: 18,
  padding: '12px 16px',
  outline: 'none',
})

const errorText: React.CSSProperties = { margin: '6px 0 0', fontSize: 13, color: C.burgundy }

export default function CompleteProfilePage() {
  const t = useTranslations('profileCompletion')
  const check = useIdentityValidation()
  const [ready, setReady] = useState(false)
  const [missing, setMissing] = useState<ProfileField[]>([])
  const [isHost, setIsHost] = useState(false)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState<string | undefined>()
  const [identity, setIdentity] = useState<IdentityValues>(EMPTY_IDENTITY)
  const [errors, setErrors] = useState<IdentityErrors>({})
  const [payout, setPayout] = useState<PayoutDraft>(() => draftFromView(null))
  const [payoutError, setPayoutError] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let live = true
    loadMe(true).then((me) => {
      if (!live) return
      if (!me) return window.location.replace('/login')
      // A new Google account owes the full role + identity flow instead.
      if (needsAccountCompletion(me)) return window.location.replace(COMPLETE_ACCOUNT_PATH)
      if (!needsProfileCompletion(me)) return window.location.replace('/explore')
      setMissing(profileMissing(me))
      setIsHost(me.is_host === true)
      setReady(true)
    })
    return () => { live = false }
  }, [])

  const wants = (f: ProfileField) => missing.includes(f)

  /** Local checks, limited to the fields on screen. */
  function validate(): boolean {
    let ok = true
    if (wants('full_name') && name.trim().length < 2) {
      setNameError(t('errors.nameRequired'))
      ok = false
    }
    const found = check.validate(identity)
    const shown: IdentityErrors = {}
    if (wants('phone') && found.phone) shown.phone = found.phone
    if (wants('id_document')) {
      for (const k of ['doc_type', 'id_number', 'id_front', 'id_back'] as const) if (found[k]) shown[k] = found[k]
    }
    setErrors(shown)
    if (Object.keys(shown).length) ok = false
    if (wants('payout') && isDestinationBlank(payout as unknown as Record<string, unknown>)) {
      setPayoutError(t('errors.payoutRequired'))
      ok = false
    }
    return ok
  }

  function body(): Record<string, unknown> {
    const id = identityPayload(identity)
    const out: Record<string, unknown> = {}
    if (wants('full_name')) out.full_name = name.trim()
    if (wants('phone')) out.phone = id.phone
    if (wants('id_document')) {
      out.doc_type = id.doc_type
      out.id_number = id.id_number
      out.id_front = id.id_front
      out.id_back = id.id_back
    }
    if (wants('payout')) out.payout = payout
    return out
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!validate()) return
    setLoading(true)
    try {
      const res = await fetch('/api/local/account/profile-completion', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body()),
      })
      if (res.status === 401) {
        window.location.href = '/login'
        return
      }
      if (res.ok || res.status === 409) {
        await loadMe(true)
        window.location.href = '/explore'
        return
      }
      if (res.status === 413) {
        setError(t('errors.tooLarge'))
        setLoading(false)
        return
      }
      const data = await res.json().catch(() => ({}))
      const fields = (data?.fields ?? {}) as Record<string, string>
      const fromServer = check.fromServer(fields, identity)
      if (Object.keys(fromServer).length) setErrors(fromServer)
      if (fields.full_name) setNameError(fields.full_name)
      if (fields.payout) setPayoutError(fields.payout)
      if (!Object.keys(fields).length) setError(data?.error || t('errors.failed'))
      setLoading(false)
    } catch {
      setError(t('errors.network'))
      setLoading(false)
    }
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        background: C.cream,
        color: C.ink,
        fontFamily: FONT,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '40px 16px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          background: '#fff',
          borderRadius: 28,
          boxShadow: '0 12px 48px rgba(42,34,32,0.12)',
          border: '1px solid rgba(42,34,32,0.06)',
          padding: '36px 28px 32px',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Quick In" style={{ height: 50, width: 'auto', margin: '0 auto', display: 'block' }} />
          <h1
            style={{
              margin: '16px 0 6px',
              fontFamily: '"Playfair Display", Georgia, serif',
              fontSize: 26,
              fontWeight: 700,
              color: C.burgundy,
            }}
          >
            {t('title')}
          </h1>
          <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5, color: C.muted }}>{t('message')}</p>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              background: 'rgba(91,15,22,0.06)',
              border: '1px solid rgba(91,15,22,0.18)',
              color: C.burgundy,
              fontSize: 14,
              borderRadius: 14,
              padding: '10px 14px',
              marginBottom: 18,
            }}
          >
            {error}
          </div>
        )}

        {!ready ? (
          <p style={{ textAlign: 'center', fontSize: 14, color: C.muted }}>{t('loading')}</p>
        ) : (
          <form onSubmit={submit} noValidate>
            {wants('full_name') && (
              <label style={{ display: 'block', marginBottom: 16 }}>
                <span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>{t('fields.fullName')}</span>
                <input
                  id="profile-full-name"
                  autoComplete="name"
                  value={name}
                  disabled={loading}
                  onChange={(e) => { setName(e.target.value); setNameError(undefined) }}
                  style={inputStyle(Boolean(nameError))}
                />
                {nameError && <p role="alert" style={errorText}>{nameError}</p>}
              </label>
            )}

            {(wants('phone') || wants('id_document')) && (
              <div style={{ marginBottom: 16 }}>
                <IdentityFields
                  idPrefix="profile"
                  value={identity}
                  onChange={setIdentity}
                  errors={errors}
                  onClearError={(f) => setErrors((e) => ({ ...e, [f]: undefined }))}
                  disabled={loading}
                  showPhone={wants('phone')}
                  showDocument={wants('id_document')}
                />
              </div>
            )}

            {wants('payout') && (
              <div style={{ marginBottom: 16 }}>
                <DestinationStep
                  kind="payout"
                  value={payout}
                  onChange={(next) => { setPayout(next); setPayoutError(undefined) }}
                  error={payoutError}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                border: 'none',
                borderRadius: 999,
                padding: '14px 18px',
                background: C.burgundy,
                color: '#fff',
                fontFamily: FONT,
                fontSize: 15.5,
                fontWeight: 700,
                cursor: loading ? 'default' : 'pointer',
                opacity: loading ? 0.7 : 1,
              }}
            >
              {loading ? t('submitting') : t('submit')}
            </button>
          </form>
        )}

        <p style={{ margin: '20px 0 0', textAlign: 'center', fontSize: 14, display: 'flex', gap: 18, justifyContent: 'center', flexWrap: 'wrap' }}>
          <a href={isHost ? '/host' : '/reservations'} style={{ color: C.burgundy, fontWeight: 600, textDecoration: 'none' }}>
            {isHost ? t('escapeHost') : t('escapeGuest')}
          </a>
          <a href="/api/auth/logout" style={{ color: C.burgundy, fontWeight: 600, textDecoration: 'none' }}>
            {t('signOut')}
          </a>
        </p>
      </div>
    </main>
  )
}
