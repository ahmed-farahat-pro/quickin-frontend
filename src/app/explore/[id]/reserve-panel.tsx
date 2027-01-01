'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import RoomNotice from '@/components/room-notice'
import { useTranslations } from 'next-intl'
import { formatPrice } from '@/lib/utils'
import { formatDisplayPrice, fxRates, isConverted } from '@/lib/currency/display'
import { displayPrice } from '@/lib/local/currency-core'
import { formatDayPrice } from '@/lib/local/booking-calendar-core'
import { useDisplayCurrency } from '@/components/providers/display-currency-provider'
import { stayQuote } from '@/lib/geo'
import { anyWeekendRate } from '@/lib/local/listing-pricing-core'
import { nightsOfStay, stayDiscountPercent } from '@/lib/local/date-pricing-core'
import type { PriceSource } from '@/lib/local/date-pricing-core'
import { roundUpToStep } from '@/lib/local/commission-core'
import { DateRangePicker } from '@/components/ui/date-range-picker'
import { useMe } from '@/components/features/auth/identity-gate'
import { ApprovalPendingNotice } from '@/components/features/auth/approval-pending-notice'
import { IdentityRejectedNotice } from '@/components/features/auth/identity-rejected-notice'
import {
  COMPLETE_ACCOUNT_PATH,
  COMPLETE_PROFILE_PATH,
  bookingIdentityBlock,
  isApprovalPending,
  isIdentityRejected,
  readIdentityState,
} from '@/lib/local/signup-identity-ui-core'

const COLORS = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  tan: '#EFE6D8',
  ink: '#2A2220',
  muted: '#6B6055',
}

const FONT = '"DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif'

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: COLORS.muted,
  marginBottom: 6,
}

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'needsLogin' }
  | { kind: 'error'; message: string }
  // Refused for the account's identity (403 + code): no phone/ID yet, or the ID
  // was rejected. Each has its own way forward, so neither is a plain error.
  | { kind: 'identityIncomplete'; href: string; profile?: boolean }
  | { kind: 'identityRejected'; message: string }
  | { kind: 'approvalPending' }
  | { kind: 'success'; nights: number; total: number }

/** What `GET /api/local/listings/:id/quote` answers — the authoritative price for
 *  a date range. Every figure already includes the platform commission, and
 *  `total` is `subtotal` with the length-of-stay discount taken off. */
type StayQuote = {
  nights: number
  subtotal: number
  discountPercent: number
  total: number
  nights_breakdown: { date: string; price: number; source: PriceSource }[]
}

export default function ReservePanel({
  listingId,
  pricePerNight,
  weekendPrice,
  weekendDays,
  monthlyWeekendPrices,
  weeklyDiscount,
  monthlyDiscount,
  currency,
  maxGuests,
  title,
  coverUrl,
  hostName,
  roomNotice,
}: {
  listingId: string
  pricePerNight: number
  weekendPrice?: number | null
  weekendDays?: number[] | null
  monthlyWeekendPrices?: Record<string, number> | null
  weeklyDiscount?: number | null
  monthlyDiscount?: number | null
  currency: string
  maxGuests: number | null
  /** For the "Review your request" and "Request sent" dialogs. */
  title: string
  coverUrl?: string | null
  hostName?: string | null
  /** Set for a Room listing: the translated "private room, not the whole place"
   *  line and its bathroom detail, shown before the guest commits. */
  roomNotice?: { text: string; detail: string | null } | null
}) {
  const t = useTranslations('listingPage')
  const tc = useTranslations('currency')
  const ti = useTranslations('signupIdentity')
  const tp = useTranslations('profileCompletion')
  const { currency: displayCurrency } = useDisplayCurrency()
  // A rejected ID blocks booking until it is replaced — say so before the guest
  // picks dates rather than after they press Reserve.
  const me = useMe()
  const idRejected = isIdentityRejected(me)
  // A new account waits for an admin before its first booking.
  const approvalPending = isApprovalPending(me)
  // A quote shown in the guest's currency is an estimate; the booking is
  // created and charged in the listing's own currency, so say which that is.
  const converted = isConverted(currency, displayCurrency)
  const price = (amount: number) => formatDisplayPrice(amount, currency, displayCurrency)
  // A calendar cell has room for the number only; the legend names the currency.
  const nightPrice = useCallback(
    (amount: number) => formatDayPrice(displayPrice(amount, currency, displayCurrency, fxRates).amount),
    [currency, displayCurrency]
  )
  const [checkIn, setCheckIn] = useState('')
  const [checkOut, setCheckOut] = useState('')
  const [adults, setAdults] = useState(1)
  const [children, setChildren] = useState(0)
  const [infants, setInfants] = useState(0)
  const [pets, setPets] = useState(0)
  const guests = adults + children // total headcount (infants/pets don't count)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  // "Review your request" — the step between Reserve and sending.
  const [reviewOpen, setReviewOpen] = useState(false)

  // The authoritative price for the chosen dates, from
  // `GET /api/local/listings/:id/quote` — the same endpoint the booking is
  // priced against and the same one the iOS app reads. It carries the per-night
  // list AND the length-of-stay discount, which is why the panel asks it rather
  // than the calendar: the calendar only prices nights, so a panel summing that
  // list showed a guest the undiscounted total and then charged them the
  // discounted one on the confirmation screen.
  //
  // These are GUEST prices — every figure is marked up and rounded for a public
  // reader server-side, so the list adds up to the subtotal and nothing has to
  // re-derive the markup on the client.
  // Kept per RANGE rather than as one latest-quote, for the same reason the
  // per-night prices used to be kept per date: a guest moving Oct 1–8 to Nov 1–8
  // is asking about a different stay that happens to be the same LENGTH, and a
  // single slot would answer the second question with the first one's price.
  const [quotes, setQuotes] = useState<Record<string, StayQuote>>({})

  const stayNights = useMemo(() => nightsOfStay(checkIn, checkOut), [checkIn, checkOut])

  // Only the nights being paid for: [checkIn, checkOut), so the checkout day is
  // never priced. The quote endpoint takes the stay, not a calendar window.
  const range = `${listingId}:${checkIn}:${checkOut}`

  // Ranges already requested, so a range whose quote failed is not asked for in
  // a loop. (A range already ANSWERED is held in `quotes` above, which is what
  // makes going back to earlier dates instant.)
  const fetched = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (stayNights.length === 0) return
    if (quotes[range] || fetched.current.has(range)) return
    fetched.current.add(range)
    const ac = new AbortController()
    ;(async () => {
      try {
        const res = await fetch(
          `/api/local/listings/${listingId}/quote?checkIn=${checkIn}&checkOut=${checkOut}`,
          { signal: ac.signal, cache: 'no-store' }
        )
        if (!res.ok) {
          // Let a transient failure be retried when the guest next changes dates.
          fetched.current.delete(range)
          return
        }
        const payload = (await res.json()) as StayQuote
        // Hold the answer to the night count we asked about. A response that
        // disagrees is not a price for this stay, and showing it would be the
        // same mismatch in a different costume.
        if (payload?.nights !== stayNights.length) return
        setQuotes((prev) => ({ ...prev, [range]: payload }))
      } catch {
        // Offline or a slow network: the panel falls back to the local estimate
        // below, which is what it always showed before the quote existed.
        fetched.current.delete(range)
      }
    })()
    return () => ac.abort()
  }, [listingId, checkIn, checkOut, range, stayNights, quotes])

  const nights = stayNights.length

  /** The quote for the dates on screen, or nothing while one is in flight — the
   *  panel shows its own estimate rather than another stay's price. */
  const liveQuote = quotes[range] ?? null

  /** Per-night prices, but only when we have every night — a partial list would
   *  add up to less than the subtotal and read as a discount. */
  const breakdown = useMemo(() => {
    if (!liveQuote) return null
    const list = liveQuote.nights_breakdown
    if (!Array.isArray(list) || list.length !== nights) return null
    return list
  }, [liveQuote, nights])

  // The local estimate is still the fallback for the moment before the quote
  // arrives (and if it never does). It knows the base and weekend rates and both
  // length-of-stay rates, which covers every listing whose host has not touched
  // their calendar.
  const local = stayQuote(checkIn, checkOut, pricePerNight, weekendPrice, weekendDays, monthlyWeekendPrices)
  const subtotal = liveQuote ? liveQuote.subtotal : local.total
  /** The length-of-stay discount, in whole percent. Off the quote when we have
   *  one; otherwise the shared rule, run on the listing's own two rates — so the
   *  estimate and the authoritative figure agree about whether a discount exists
   *  even before the quote lands. */
  const discountPercent = liveQuote
    ? liveQuote.discountPercent
    : stayDiscountPercent(nights, weeklyDiscount, monthlyDiscount)
  // roundUpToStep matches what the server does to the discounted total, so the
  // estimate lands on the same multiple of 10 the quote will.
  const total = liveQuote
    ? liveQuote.total
    : discountPercent > 0
      ? roundUpToStep(subtotal * (1 - discountPercent / 100))
      : subtotal
  const discountAmount = subtotal - total

  const weekendActive = anyWeekendRate(weekendPrice, monthlyWeekendPrices) !== null && !!weekendDays && weekendDays.length > 0
  /** Itemise only when the nights actually differ. A stay at one flat rate reads
   *  better as "3,000 × 3 nights" than as the same number written three times. */
  const varies = !!breakdown && breakdown.some((n) => n.price !== breakdown[0].price)

  async function handleReserve() {
    setStatus({ kind: 'loading' })
    try {
      const res = await fetch('/api/local/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listing_id: listingId,
          check_in: checkIn,
          check_out: checkOut,
          guests,
          adults,
          children,
          infants,
          pets,
        }),
      })

      if (res.status === 401) {
        setReviewOpen(false)
        setStatus({ kind: 'needsLogin' })
        return
      }

      const data = await res.json().catch(() => ({}))

      // Switch on the code, never the message.
      const block = bookingIdentityBlock(res.status, data)
      // An identity refusal is answered in the panel, with its own way forward.
      if (block) setReviewOpen(false)
      if (block?.kind === 'incomplete') {
        setStatus({ kind: 'identityIncomplete', href: COMPLETE_ACCOUNT_PATH })
        return
      }
      if (block?.kind === 'profile') {
        setStatus({ kind: 'identityIncomplete', href: COMPLETE_PROFILE_PATH, profile: true })
        return
      }
      if (block?.kind === 'pending') {
        setStatus({ kind: 'approvalPending' })
        return
      }
      if (block?.kind === 'rejected') {
        setStatus({ kind: 'identityRejected', message: block.message })
        return
      }

      if (res.status === 201) {
        setReviewOpen(false)
        setStatus({
          kind: 'success',
          nights,
          total: typeof data.total_price === 'number' ? data.total_price : total,
        })
        return
      }

      // 400 and anything else → surface the server error message.
      setStatus({
        kind: 'error',
        message: data.error || t('errors.generic'),
      })
    } catch {
      setStatus({
        kind: 'error',
        message: t('errors.network'),
      })
    }
  }

  const canReserve =
    nights > 0 && guests >= 1 && status.kind !== 'loading' && !idRejected && !approvalPending

  const guestSummary = [
    `${t('guestTypes.adults')} ${adults}`,
    children > 0 ? `${t('guestTypes.children')} ${children}` : null,
    infants > 0 ? `${t('guestTypes.infants')} ${infants}` : null,
    pets > 0 ? `${t('guestTypes.pets')} ${pets}` : null,
  ].filter(Boolean).join(' · ')
  const dateFmt = (iso: string) =>
    iso
      ? new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
          .format(new Date(`${iso}T00:00:00Z`))
      : ''
  const hostFirst = (hostName ?? '').trim().split(/\s+/)[0] || ''

  const priceSummary = (
      <div
        style={{
          marginTop: 18,
          paddingTop: 16,
          borderTop: `1px solid rgba(42,34,32,0.10)`,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 14,
            color: COLORS.ink,
          }}
        >
          <span>
            {varies || weekendActive
              ? t('nightsCount', { nights })
              : `${price(breakdown?.[0]?.price ?? pricePerNight)} × ${t('nightsCount', { nights })}`}
          </span>
          <span style={{ fontWeight: 700 }}>{price(subtotal)}</span>
        </div>

        {/* The nightly prices behind that number. Shown only when the nights
            differ from each other — that is exactly when a guest would otherwise
            have no way to tell where the total came from, and it is what a host
            pricing a weekend or a holiday wants them to see. */}
        {varies && breakdown && (
          <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 5 }}>
            {breakdown.map((night) => (
              <li
                key={night.date}
                style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: COLORS.muted }}
              >
                <span>
                  {new Intl.DateTimeFormat(undefined, {
                    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
                  }).format(new Date(`${night.date}T00:00:00Z`))}
                </span>
                <span style={{ fontWeight: night.source === 'custom' ? 700 : 500, color: COLORS.ink }}>
                  {price(night.price)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {/* The host's length-of-stay discount, named and priced. Shown as its
            own line rather than folded into the total: a guest who qualified for
            it by stretching their stay should be able to see that it landed, and
            a guest who did not should not be shown a row that says nothing. */}
        {discountPercent > 0 && nights > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: 10,
              fontSize: 14,
              fontWeight: 600,
              color: COLORS.burgundy,
            }}
          >
            <span>{t('stayDiscount', { percent: discountPercent })}</span>
            <span>−{price(discountAmount)}</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: 12,
            paddingTop: 12,
            borderTop: `1px solid rgba(42,34,32,0.10)`,
            fontSize: 16,
            fontWeight: 800,
            color: COLORS.burgundy,
          }}
        >
          <span>{t('total')}</span>
          <span>{price(total)}</span>
        </div>
        {converted && nights > 0 && (
          // The authoritative number, under the estimate: this is what the
          // booking will actually be for.
          <p style={{ margin: '8px 0 0', fontSize: 12.5, color: COLORS.muted, textAlign: 'end' }}>
            {formatPrice(total, currency)} · {tc('chargedIn', { currency })}
          </p>
        )}
      </div>
  )

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 30, fontWeight: 800, color: COLORS.burgundy }}>
          {price(pricePerNight)}
        </span>
        <span style={{ fontSize: 15, color: COLORS.muted }}>{t('perNight')}</span>
      </div>
      <p style={{ margin: '6px 0 18px', fontSize: 13, color: COLORS.muted }}>
        {converted
          ? tc('approx', { currency })
          : t('pricesIn', { currency })}
      </p>

      {/* Date range picker (custom, replaces native date inputs) */}
      <DateRangePicker
        checkIn={checkIn}
        checkOut={checkOut}
        checkInLabel={t('checkIn')}
        checkOutLabel={t('checkOut')}
        nightsLabel={(n) => t('nightsCount', { nights: n })}
        listingId={listingId}
        formatNightPrice={nightPrice}
        priceLegend={t('calendarPrices', { currency: displayPrice(1, currency, displayCurrency, fxRates).currency })}
        lowerLabel={t('cheaperNight')}
        higherLabel={t('pricierNight')}
        onChange={(ci, co) => {
          setCheckIn(ci)
          setCheckOut(co)
          setStatus({ kind: 'idle' })
        }}
      />

      <div style={{ marginTop: 12 }}>
        <label style={labelStyle}>{t('guests')}</label>
        <div style={{ border: `1px solid rgba(42,34,32,0.14)`, borderRadius: 12, overflow: 'hidden' }}>
          <GuestRow label={t('guestTypes.adults')} sub={t('guestTypes.adultsSub')} value={adults} min={1} max={maxGuests || 16}
            onChange={(v) => { setAdults(v); setStatus({ kind: 'idle' }) }} />
          <GuestRow label={t('guestTypes.children')} sub={t('guestTypes.childrenSub')} value={children} min={0}
            max={maxGuests ? Math.max(0, maxGuests - adults) : 10}
            onChange={(v) => { setChildren(v); setStatus({ kind: 'idle' }) }} divider />
          <GuestRow label={t('guestTypes.infants')} sub={t('guestTypes.infantsSub')} value={infants} min={0} max={5}
            onChange={(v) => { setInfants(v); setStatus({ kind: 'idle' }) }} divider />
          <GuestRow label={t('guestTypes.pets')} sub={t('guestTypes.petsSub')} value={pets} min={0} max={5}
            onChange={(v) => { setPets(v); setStatus({ kind: 'idle' }) }} divider />
        </div>
        {maxGuests ? (
          <p style={{ margin: '6px 2px 0', fontSize: 12, color: COLORS.muted }}>
            {t('maxGuests', { count: maxGuests })}
          </p>
        ) : null}
      </div>

      {/* Live total — only once there is a stay to price. Until then a hint
          is the one call to action, and there is no Reserve button. */}
      {nights > 0 ? (
        priceSummary
      ) : (
        <p style={{ margin: '18px 0 0', fontSize: 13.5, color: COLORS.muted, textAlign: 'center' }}>
          {t('pickDates')}
        </p>
      )}

      {idRejected && status.kind !== 'identityRejected' && (
        <IdentityRejectedNotice
          note={readIdentityState(me).verification_note}
          style={{ marginTop: 18 }}
        />
      )}

      {(approvalPending || status.kind === 'approvalPending') && !idRejected && (
        <ApprovalPendingNotice style={{ marginTop: 18 }} />
      )}

      {roomNotice && status.kind !== 'success' && (
        <RoomNotice text={roomNotice.text} detail={roomNotice.detail} style={{ marginTop: 18 }} />
      )}

      {nights > 0 && status.kind !== 'success' && (
      <button
        type="button"
        onClick={() => {
          if (status.kind === 'error') setStatus({ kind: 'idle' })
          setReviewOpen(true)
        }}
        disabled={!canReserve}
        style={{
          marginTop: 18,
          width: '100%',
          padding: '14px',
          fontSize: 16,
          fontWeight: 700,
          fontFamily: FONT,
          color: '#fff',
          background: COLORS.burgundy,
          border: 'none',
          borderRadius: 14,
          cursor: canReserve ? 'pointer' : 'not-allowed',
          opacity: canReserve ? 1 : 0.55,
        }}
      >
        {status.kind === 'loading' ? t('reserving') : t('reserve')}
      </button>
      )}

      {/* Feedback */}
      {status.kind === 'needsLogin' && (
        <div
          style={{
            marginTop: 14,
            padding: '12px 14px',
            borderRadius: 12,
            background: COLORS.tan,
            fontSize: 14,
            color: COLORS.ink,
          }}
        >
          {t('needsLogin')}{' '}
          <a
            href="/login"
            style={{ color: COLORS.burgundy, fontWeight: 700, textDecoration: 'none' }}
          >
            {t('logIn')}
          </a>
        </div>
      )}

      {status.kind === 'error' && !reviewOpen && (
        <div
          style={{
            marginTop: 14,
            padding: '12px 14px',
            borderRadius: 12,
            background: 'rgba(91,15,22,0.08)',
            border: `1px solid rgba(91,15,22,0.2)`,
            fontSize: 14,
            color: COLORS.burgundy,
            fontWeight: 600,
          }}
        >
          {status.message}
        </div>
      )}

      {status.kind === 'identityIncomplete' && (
        <div
          style={{
            marginTop: 14,
            padding: '12px 14px',
            borderRadius: 12,
            background: COLORS.tan,
            fontSize: 14,
            color: COLORS.ink,
          }}
        >
          {status.profile ? tp('message') : ti('booking.incomplete')}{' '}
          <a
            href={status.href}
            style={{ color: COLORS.burgundy, fontWeight: 700, textDecoration: 'none' }}
          >
            {ti('booking.completeCta')}
          </a>
        </div>
      )}

      {status.kind === 'identityRejected' && (
        <IdentityRejectedNotice message={status.message} style={{ marginTop: 14 }} />
      )}

      {reviewOpen && (
        <Dialog onClose={() => status.kind !== 'loading' && setReviewOpen(false)} label={t('review.title')}>
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: COLORS.ink }}>{t('review.title')}</h2>
          <p style={{ margin: '6px 0 18px', fontSize: 14, color: COLORS.muted }}>{t('review.subtitle')}</p>

          {/* The place */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} alt="" style={{ width: 64, height: 64, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }} />
            ) : (
              <div style={{ width: 64, height: 64, borderRadius: 12, background: COLORS.tan, flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{title}</div>
              {hostName && (
                <div style={{ fontSize: 13, color: COLORS.muted }}>{t('review.hostedBy', { name: hostName })}</div>
              )}
            </div>
          </div>

          {roomNotice && <RoomNotice text={roomNotice.text} detail={roomNotice.detail} style={{ marginBottom: 16 }} />}

          {/* Your stay */}
          <div style={{ background: COLORS.cream, borderRadius: 16, marginBottom: 18 }}>
            <ReviewRow
              label={t('review.dates')}
              value={`${dateFmt(checkIn)} → ${dateFmt(checkOut)} · ${t('nightsCount', { nights })}`}
              edit={t('review.edit')}
              onEdit={() => setReviewOpen(false)}
              disabled={status.kind === 'loading'}
            />
            <div style={{ height: 1, background: 'rgba(42,34,32,0.08)', margin: '0 14px' }} />
            <ReviewRow
              label={t('guests')}
              value={guestSummary}
              edit={t('review.edit')}
              onEdit={() => setReviewOpen(false)}
              disabled={status.kind === 'loading'}
            />
          </div>

          <div style={{ fontSize: 16, fontWeight: 700, color: COLORS.ink }}>{t('review.price')}</div>
          {priceSummary}

          {/* Reassurance: nothing is charged now. */}
          <div
            style={{
              display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 18,
              padding: '14px 16px', borderRadius: 16, background: 'rgba(15,81,50,0.08)',
            }}
          >
            <span aria-hidden style={{ fontSize: 18, lineHeight: 1.2, color: '#0f5132' }}>✓</span>
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: COLORS.ink }}>{t('review.noChargeTitle')}</div>
              <div style={{ fontSize: 13.5, color: COLORS.muted, marginTop: 2 }}>{t('review.noChargeBody')}</div>
            </div>
          </div>

          {status.kind === 'error' && (
            <div
              role="alert"
              style={{
                marginTop: 14, padding: '12px 14px', borderRadius: 12,
                background: 'rgba(91,15,22,0.08)', border: `1px solid rgba(91,15,22,0.2)`,
                fontSize: 14, color: COLORS.burgundy, fontWeight: 600,
              }}
            >
              {status.message}
            </div>
          )}

          <button
            type="button"
            onClick={handleReserve}
            disabled={status.kind === 'loading'}
            style={{
              marginTop: 18, width: '100%', padding: '15px', fontSize: 16, fontWeight: 700,
              fontFamily: FONT, color: '#fff', background: COLORS.burgundy, border: 'none',
              borderRadius: 14, cursor: status.kind === 'loading' ? 'wait' : 'pointer',
              opacity: status.kind === 'loading' ? 0.75 : 1,
            }}
          >
            {status.kind === 'loading' ? t('review.sending') : t('review.send')}
          </button>
        </Dialog>
      )}

      {status.kind === 'success' && (
        <Dialog onClose={() => setStatus({ kind: 'idle' })} label={t('success.title')} centered>
          <div style={{ textAlign: 'center' }}>
            <div
              aria-hidden
              style={{
                width: 64, height: 64, borderRadius: 999, margin: '0 auto 14px',
                background: COLORS.burgundy, color: COLORS.cream, fontSize: 30,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              ✓
            </div>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: COLORS.ink }}>{t('success.title')}</h2>
            <p style={{ margin: '8px 0 16px', fontSize: 15, color: COLORS.muted, lineHeight: 1.45 }}>
              {hostFirst
                ? t('sent.subtitleHost', { host: hostFirst, nights: status.nights, title })
                : t('sent.subtitle', { nights: status.nights, title })}
            </p>
          </div>

          {/* The request that was just created — in the currency it was created
              in, never the converted estimate. */}
          <div style={{ background: COLORS.tan, borderRadius: 16, padding: '12px 14px', fontSize: 13.5, color: COLORS.muted }}>
            <div>{dateFmt(checkIn)} → {dateFmt(checkOut)} · {guestSummary}</div>
            <div style={{ height: 1, background: 'rgba(42,34,32,0.08)', margin: '10px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
              <span>{t('total')}</span>
              <strong style={{ color: COLORS.burgundy }}>{formatPrice(status.total, currency)}</strong>
            </div>
          </div>

          {/* What happens next — so a pending request doesn't feel like a dead end. */}
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.muted, marginBottom: 10 }}>{t('sent.nextTitle')}</div>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
              {[t('sent.step1'), t('sent.step2'), t('sent.step3')].map((step, i) => (
                <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, color: COLORS.ink }}>
                  <span
                    aria-hidden
                    style={{
                      width: 22, height: 22, flexShrink: 0, borderRadius: 999, background: COLORS.burgundy,
                      color: '#fff', fontSize: 12, fontWeight: 700,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>

          <a
            href="/reservations"
            style={{
              display: 'block', marginTop: 20, textAlign: 'center', padding: '14px',
              fontSize: 16, fontWeight: 700, color: '#fff', background: COLORS.burgundy,
              borderRadius: 14, textDecoration: 'none',
            }}
          >
            {t('sent.viewBookings')}
          </a>
          <button
            type="button"
            onClick={() => setStatus({ kind: 'idle' })}
            style={{
              display: 'block', width: '100%', marginTop: 6, padding: '12px', background: 'none',
              border: 'none', fontFamily: FONT, fontSize: 15, fontWeight: 700, color: COLORS.burgundy, cursor: 'pointer',
            }}
          >
            {t('sent.done')}
          </button>
        </Dialog>
      )}
    </div>
  )
}

function GuestRow({
  label, sub, value, min, max, onChange, divider,
}: {
  label: string
  sub: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  divider?: boolean
}) {
  const t = useTranslations('listingPage')
  const round = (enabled: boolean): React.CSSProperties => ({
    width: 30, height: 30, borderRadius: 999, border: `1px solid rgba(42,34,32,0.22)`,
    background: '#fff', color: enabled ? COLORS.burgundy : 'rgba(42,34,32,0.25)',
    fontSize: 18, lineHeight: 1, cursor: enabled ? 'pointer' : 'not-allowed',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0,
  })
  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '11px 13px',
        borderTop: divider ? `1px solid rgba(42,34,32,0.10)` : undefined,
      }}
    >
      <div>
        <div style={{ fontSize: 14.5, fontWeight: 600, color: COLORS.ink }}>{label}</div>
        <div style={{ fontSize: 12, color: COLORS.muted }}>{sub}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button type="button" aria-label={t('decrease', { label })} disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))} style={round(value > min)}>−</button>
        <span style={{ minWidth: 16, textAlign: 'center', fontSize: 15, fontWeight: 600, color: COLORS.ink }}>{value}</span>
        <button type="button" aria-label={t('increase', { label })} disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))} style={round(value < max)}>+</button>
      </div>
    </div>
  )
}

/** One "Dates / Guests" row of the review dialog, with an Edit link back. */
function ReviewRow({
  label, value, edit, onEdit, disabled,
}: { label: string; value: string; edit: string; onEdit: () => void; disabled?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...labelStyle, marginBottom: 2 }}>{label}</div>
        <div style={{ fontSize: 14.5, fontWeight: 600, color: COLORS.ink }}>{value}</div>
      </div>
      <button
        type="button"
        onClick={onEdit}
        disabled={disabled}
        style={{
          background: 'none', border: 'none', padding: 4, fontFamily: FONT, fontSize: 14,
          fontWeight: 700, color: COLORS.burgundy, cursor: disabled ? 'default' : 'pointer',
          textDecoration: 'underline',
        }}
      >
        {edit}
      </button>
    </div>
  )
}

/** A modal over a dim backdrop: a bottom sheet on phones, a centred card on
 *  wider screens (`centered` keeps it centred everywhere). Escape and the
 *  backdrop close it; the page behind stops scrolling while it is open. */
function Dialog({
  children, onClose, label, centered,
}: { children: React.ReactNode; onClose: () => void; label: string; centered?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])
  return (
    <div
      className={`qk-dialog${centered ? ' qk-dialog--centered' : ''}`}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <style>{`
        .qk-dialog { position: fixed; inset: 0; z-index: 1000; background: rgba(20,14,12,0.5);
          display: flex; align-items: center; justify-content: center; padding: 20px; }
        .qk-dialog__card { background: #fff; width: 100%; max-width: 460px; max-height: calc(100vh - 40px);
          overflow-y: auto; border-radius: 24px; padding: 24px; box-shadow: 0 24px 60px rgba(0,0,0,0.25);
          font-family: ${FONT}; position: relative; }
        @media (max-width: 640px) {
          .qk-dialog:not(.qk-dialog--centered) { align-items: flex-end; padding: 0; }
          .qk-dialog:not(.qk-dialog--centered) .qk-dialog__card { max-width: none; border-radius: 24px 24px 0 0;
            max-height: 92vh; padding-bottom: calc(24px + env(safe-area-inset-bottom)); }
        }
      `}</style>
      <div className="qk-dialog__card" role="dialog" aria-modal="true" aria-label={label}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          style={{
            position: 'absolute', top: 14, insetInlineEnd: 14, width: 32, height: 32, borderRadius: 999,
            border: 'none', background: COLORS.tan, color: COLORS.ink, fontSize: 18, cursor: 'pointer', lineHeight: 1,
          }}
        >
          ×
        </button>
        {children}
      </div>
    </div>
  )
}
