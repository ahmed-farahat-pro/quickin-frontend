// My reservations (no Supabase) — the signed-in user's bookings.
import type { Metadata } from 'next'
import type { Booking, Dispute } from '@/lib/types'
import { viewer, backendFetchOr } from '@/lib/backend'
import { cookies } from 'next/headers'
import { getLocale, getTranslations } from 'next-intl/server'
import RoomNotice from '@/components/room-notice'
import { isRoomPropertyType, roomBathroomOf } from '@/lib/local/listing-room-policy'
import { getRequestOrigin } from '@/lib/site-origin'
import { localeToBcp47, type Locale } from '@/i18n/config'
import { formatPrice } from '@/lib/utils'
import { formatDisplayPrice, isConverted } from '@/lib/currency/display'
import { getRequestCurrency } from '@/lib/currency/request-currency'
import { ReservationActions } from './reservation-actions'
import { DisputePanel } from '@/components/dispute-panel'
import { StayPassCard } from './stay-pass-card'
import { ReservationsFilter } from './reservations-filter'
import { reservationBucketFor } from '@/lib/local/reservation-filter-core'
import { everPaid, paymentStageFor } from '@/lib/local/payment-flow-core'
import { PhoneCountryTag } from '@/components/features/phone/phone-country-tag'
import { DEFAULT_CHECK_IN_TIME, DEFAULT_CHECK_OUT_TIME, formatCheckTime } from '@/lib/local/check-times-core'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reservationsLocal')
  return {
    title: t('meta.title'),
    description: t('meta.description'),
    alternates: { canonical: '/reservations' },
    robots: { index: false, follow: true },
    openGraph: {
      title: t('meta.ogTitle'),
      description: t('meta.ogDescription'),
      url: '/reservations',
      type: 'website',
      siteName: 'Quick In',
      images: [{ url: '/logo.png', width: 700, height: 454, alt: 'Quick In' }],
    },
  }
}

const FALLBACK_IMG =
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=800&q=80'

const COLORS = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  tan: '#EFE6D8',
  ink: '#2A2220',
  muted: '#6B6055',
}

const FONT = '"DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif'

function fmtDate(d: string, bcp47: string): string {
  // d is YYYY-MM-DD — formatted in the active locale's BCP47 tag.
  const date = new Date(d + 'T00:00:00')
  if (Number.isNaN(date.getTime())) return d
  return date.toLocaleDateString(bcp47, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

const BACK_LINK_STYLE = {
  color: COLORS.burgundy,
  textDecoration: 'none',
  fontWeight: 600,
  fontSize: 14,
} as const

// `accountLabel` is only passed when the visitor is signed in — /account
// redirects to /login, so offering it to a signed-out visitor would dead-end.
function Header({
  backLabel,
  accountLabel,
}: {
  backLabel: string
  accountLabel?: string
}) {
  return (
    <header
      style={{
        background: `linear-gradient(180deg, ${COLORS.tan} 0%, ${COLORS.cream} 100%)`,
        borderBottom: `1px solid rgba(91,15,22,0.10)`,
        padding: '20px 24px',
      }}
    >
      <div
        style={{
          maxWidth: 980,
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <a href="/explore" style={{ display: 'inline-flex', alignItems: 'center' }}>
          <img
            src="/logo.png"
            alt="Quick In"
            height={40}
            style={{ height: 40, width: 'auto', display: 'block' }}
          />
        </a>
        <nav
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          {accountLabel && (
            <a href="/account" style={BACK_LINK_STYLE}>
              ← {accountLabel}
            </a>
          )}
          <a href="/explore" style={BACK_LINK_STYLE}>
            ← {backLabel}
          </a>
        </nav>
      </div>
    </header>
  )
}

/** First name for a greeting, from whatever the account actually has. */
function firstNameOf(u: { full_name: string | null; email: string }): string {
  const name = u.full_name?.trim() || u.email.split('@')[0] || ''
  return name.split(' ')[0] || ''
}

export default async function ReservationsPage() {
  const user = await viewer()
  const t = await getTranslations('reservationsLocal')

  return (
    <main
      style={{
        minHeight: '100vh',
        background: COLORS.cream,
        color: COLORS.ink,
        fontFamily: FONT,
      }}
    >
      {/* On phones each reservation card stacks: full-width image on top, then
          details and price below. Inline styles can't carry media queries. */}
      <style>{`
        @media (max-width: 560px) {
          .qk-res-card {
            grid-template-columns: 1fr !important;
          }
          .qk-res-card .qk-res-img {
            width: 100% !important;
            height: 180px !important;
            min-height: 0 !important;
          }
          .qk-res-card .qk-res-body {
            padding: 16px 18px 0 !important;
          }
          .qk-res-card .qk-res-price {
            padding: 0 18px 18px !important;
            text-align: left !important;
            align-self: start !important;
          }
        }
      `}</style>

      <Header
        backLabel={t('backToExplore')}
        accountLabel={user ? t('backToAccount') : undefined}
      />

      <section
        style={{
          maxWidth: 980,
          margin: '0 auto',
          padding: '36px 24px 72px',
        }}
      >
        {!user ? (
          <div
            style={{
              textAlign: 'center',
              padding: '64px 24px',
              color: COLORS.muted,
            }}
          >
            <h1
              style={{
                margin: 0,
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: 30,
                fontWeight: 700,
                color: COLORS.burgundy,
              }}
            >
              {t('signedOut.title')}
            </h1>
            <p style={{ margin: '12px 0 22px', fontSize: 15 }}>
              {t('signedOut.subtitle')}
            </p>
            <a
              href="/login"
              style={{
                display: 'inline-block',
                color: '#fff',
                background: COLORS.burgundy,
                textDecoration: 'none',
                fontWeight: 700,
                padding: '12px 26px',
                borderRadius: 999,
              }}
            >
              {t('signedOut.logIn')}
            </a>
          </div>
        ) : (
          <ReservationsList
            userId={user.id}
            firstName={firstNameOf(user)}
            isHost={user.is_host}
          />
        )}
      </section>
    </main>
  )
}

async function ReservationsList({
  userId,
  firstName,
  isHost,
}: {
  userId: string
  firstName: string
  isHost: boolean
}) {
  const bookings = await backendFetchOr<Booking[]>('/api/local/bookings', [])
  // Which of these can still be disputed, and which already have one — resolved
  // server-side in one query so the eligibility rule lives in exactly one place
  // (disputes-core) rather than being re-derived per client.
  // Tolerated rather than awaited bare: if migrate-disputes hasn't run on this
  // database, these throw — and a guest's reservations list must not 500 over a
  // feature that simply isn't available yet. It degrades to "no dispute UI".
  //
  // TWO calls, because the backend answers two different shapes on the same URL:
  //   /api/local/disputes            -> { disputes, categories }
  //   /api/local/disputes?eligible=1 -> { eligible, existing }
  // Asking only the first and destructuring `eligible` off it is a silent 200,
  // not an error, so backendFetchOr's fallback never fires — `eligible` came
  // back undefined and `eligible.includes(b.id)` below took the whole page down
  // for every guest who had at least one booking.
  const [disputeList, disputeState] = await Promise.all([
    backendFetchOr<{ disputes: Dispute[] }>('/api/local/disputes', { disputes: [] }),
    backendFetchOr<{ eligible: string[]; existing: Record<string, string> }>(
      '/api/local/disputes?eligible=1',
      { eligible: [], existing: {} },
    ),
  ])
  // Belt and braces: a 200 carrying a shape we didn't expect must degrade to
  // "no dispute UI", never to a 500 on the guest's own reservations.
  const myDisputes = Array.isArray(disputeList?.disputes) ? disputeList.disputes : []
  const eligible = Array.isArray(disputeState?.eligible) ? disputeState.eligible : []
  const disputeByBooking = new Map(myDisputes.map((d) => [d.booking_id, d]))
  const t = await getTranslations('reservationsLocal')
  // Absolute origin for the stay-pass QR (see StayPassCard).
  const origin = await getRequestOrigin()
  const tHost = await getTranslations('hostPage.dashboard')
  const bcp47 = localeToBcp47((await getLocale()) as Locale)
  // A booking's total is a real charge, so it stays in the currency it was made
  // in. The guest's chosen currency gets a second, clearly-approximate line
  // under it rather than replacing the number they will actually be billed.
  const displayCurrency = await getRequestCurrency()
  const tRoom = await getTranslations('roomListing')
  const tCurrency = await getTranslations('currency')

  return (
    <>
      <h1
        style={{
          margin: '0 0 6px',
          fontFamily: '"Playfair Display", Georgia, serif',
          fontSize: 'clamp(26px, 4vw, 34px)',
          fontWeight: 700,
          letterSpacing: '-0.02em',
          color: COLORS.burgundy,
        }}
      >
        {t('listTitle', { name: firstName })}
      </h1>
      {/* Says out loud what this page is: the guest side. Hosts see the
          companion note below pointing at the host side. */}
      <p style={{ margin: '0 0 4px', fontSize: 15, color: COLORS.muted }}>
        {t('tripsHint')}
      </p>
      <p style={{ margin: '0 0 20px', fontSize: 15, color: COLORS.muted }}>
        {bookings.length === 0
          ? t('noneYet')
          : t('countBooked', { count: bookings.length })}
      </p>

      {/* Hosts see reservations in two places — here (stays they booked) and on
          /host (requests for their listings). Name the other one so the split is
          obvious rather than confusing. Guests never see this. */}
      {isHost && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            gap: '2px 8px',
            margin: '0 0 26px',
            padding: '11px 15px',
            background: COLORS.tan,
            border: '1px solid rgba(91,15,22,0.10)',
            borderRadius: 14,
            fontSize: 14,
            lineHeight: 1.6,
            color: COLORS.muted,
          }}
        >
          <a
            href="/host"
            style={{
              color: COLORS.burgundy,
              fontWeight: 700,
              textDecoration: 'underline',
              textUnderlineOffset: 3,
            }}
          >
            {tHost('tabs.reservations')}
          </a>
          <span aria-hidden>—</span>
          <span>{tHost('reservationsHint')}</span>
        </div>
      )}

      {bookings.length === 0 ? (
        <div
          style={{
            background: '#fff',
            borderRadius: 22,
            border: `1px solid rgba(42,34,32,0.06)`,
            boxShadow: '0 6px 24px rgba(42,34,32,0.06)',
            padding: '48px 24px',
            textAlign: 'center',
            color: COLORS.muted,
          }}
        >
          <p style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 700, color: COLORS.ink }}>
            {t('emptyTitle')}
          </p>
          <p style={{ margin: '0 0 18px', fontSize: 15 }}>
            {t('emptyState')}
          </p>
          <a
            href="/explore"
            style={{
              display: 'inline-block',
              color: '#fff',
              background: COLORS.burgundy,
              textDecoration: 'none',
              fontWeight: 700,
              padding: '11px 24px',
              borderRadius: 999,
            }}
          >
            {t('browseStays')}
          </a>
        </div>
      ) : (
        <ReservationsFilter
          labels={{
            all: t('filter.label.all'),
            pending: t('filter.label.pending'),
            awaiting_payment: t('filter.label.awaiting_payment'),
            under_review: t('filter.label.under_review'),
            confirmed: t('filter.label.confirmed'),
            completed: t('filter.label.completed'),
            cancelled: t('filter.label.cancelled'),
            partially_refunded: t('filter.label.partially_refunded'),
            refunded: t('filter.label.refunded'),
            rejected: t('filter.label.rejected'),
          }}
          emptyMessages={{
            all: t('filter.empty.all'),
            pending: t('filter.empty.pending'),
            awaiting_payment: t('filter.empty.awaiting_payment'),
            under_review: t('filter.empty.under_review'),
            confirmed: t('filter.empty.confirmed'),
            completed: t('filter.empty.completed'),
            cancelled: t('filter.empty.cancelled'),
            partially_refunded: t('filter.empty.partially_refunded'),
            refunded: t('filter.empty.refunded'),
            rejected: t('filter.empty.rejected'),
          }}
          showAllLabel={t('filter.showAll')}
          groupLabel={t('filter.group')}
          items={bookings.map((b) => {
            // The bookings API doesn't return a currency column (BOOKING_COLS in
            // the backend's db.ts joins the listing but never selects
            // l.currency), so `b.currency` arrives undefined — and formatPrice
            // renders an empty code as "$". Every listing is priced in EGP, and
            // the listings table itself defaults the column to 'EGP', so that is
            // the right floor here. Same guard as /pay/[id]/page.tsx.
            const currency = b.currency ?? 'EGP'
            return {
              id: b.id,
              // Folded here rather than client-side: the bucket depends on the payment
              // stage, and `paymentStageFor` is the one thing allowed to decide that —
              // the same call ReservationActions below is given. Only the answer
              // crosses the server/client boundary.
              bucket: reservationBucketFor({
                status: b.status,
                paymentStage: paymentStageFor({
                  status: b.status,
                  payment_state: b.payment_state ?? b.payment_status,
                  payment_proof_status: b.payment_proof_status,
                  paid_at: b.paid_at,
                }),
                refundPercent: b.refund_percent,
                // A separate question from the stage, which calls everything cancelled
                // `not_payable`. Without it, a booking cancelled before it was ever paid
                // carried the policy's 100% and read as "Refunded".
                wasPaid: everPaid({
                  status: b.status,
                  payment_state: b.payment_state ?? b.payment_status,
                  payment_proof_status: b.payment_proof_status,
                  paid_at: b.paid_at,
                }),
              }),
              card: (
            <article
              key={b.id}
              className="qk-res-card"
              style={{
                display: 'grid',
                gridTemplateColumns: '160px 1fr auto',
                gap: 20,
                background: '#fff',
                borderRadius: 20,
                border: `1px solid rgba(42,34,32,0.06)`,
                boxShadow: '0 6px 24px rgba(42,34,32,0.07)',
                overflow: 'hidden',
                alignItems: 'stretch',
              }}
            >
              <div
                className="qk-res-img"
                style={{
                  width: 160,
                  minHeight: 130,
                  background: COLORS.tan,
                }}
              >
                <img
                  src={b.image || FALLBACK_IMG}
                  alt={b.title}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
              </div>

              <div className="qk-res-body" style={{ padding: '18px 0', minWidth: 0 }}>
                <h2
                  style={{
                    margin: 0,
                    fontSize: 18,
                    fontWeight: 700,
                    color: COLORS.ink,
                  }}
                >
                  {b.title}
                </h2>
                {b.location && (
                  <p
                    style={{
                      margin: '4px 0 0',
                      fontSize: 14,
                      color: COLORS.muted,
                    }}
                  >
                    {b.location}
                  </p>
                )}
                <p
                  style={{
                    margin: '12px 0 0',
                    fontSize: 14,
                    color: COLORS.ink,
                  }}
                >
                  {fmtDate(b.check_in, bcp47)} → {fmtDate(b.check_out, bcp47)}
                </p>
                {/* The listing's arrival / departure times (defaults 14:00 / 12:00). */}
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: 14,
                    color: COLORS.muted,
                  }}
                >
                  {t('checkTimes', {
                    checkIn: formatCheckTime(b.check_in_time, bcp47, DEFAULT_CHECK_IN_TIME),
                    checkOut: formatCheckTime(b.check_out_time, bcp47, DEFAULT_CHECK_OUT_TIME),
                  })}
                </p>
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: 14,
                    color: COLORS.muted,
                  }}
                >
                  {t('guestsCount', { count: b.guests })}
                </p>
                {/* A Room booking is one private room in a shared home — the guest
                    is reminded here, not only before booking. */}
                {isRoomPropertyType(b.listing_property_type) && (() => {
                  const bath = roomBathroomOf(b.listing_amenities)
                  return (
                    <RoomNotice
                      text={tRoom('notice')}
                      detail={bath ? tRoom(bath === 'private' ? 'privateBathroomNote' : 'sharedBathroomNote') : null}
                      style={{ marginTop: 10 }}
                    />
                  )
                })()}
                {/* The host's number, so the guest can call about arrival. The
                    backend only fills it once the stay is confirmed AND paid —
                    render it when present, never re-derive that rule here. */}
                {b.host_phone && (
                  <p
                    style={{
                      margin: '4px 0 0',
                      fontSize: 14,
                      color: COLORS.muted,
                    }}
                  >
                    {t('hostPhone')}:{' '}
                    <PhoneCountryTag phone={b.host_phone} />
                    <a
                      href={`tel:${b.host_phone.replace(/[^\d+]/g, '')}`}
                      dir="ltr"
                      style={{
                        color: COLORS.burgundy,
                        fontWeight: 700,
                        textDecoration: 'none',
                        unicodeBidi: 'isolate',
                      }}
                    >
                      {b.host_phone}
                    </a>
                  </p>
                )}
                <ReservationActions
                  bookingId={b.id}
                  status={b.status}
                  paid={b.payment_status === 'paid'}
                  // The raw rollup and the latest proof. `payment_state` is the OLD
                  // web API's name for the column and is ABSENT from today's payload,
                  // so reading it alone handed `undefined` to paymentStageFor, which
                  // normalizes that to 'unpaid' — and a guest whose transfer was
                  // already submitted was offered "Pay now" again. That is the exact
                  // double-payment bug the note in reservation-actions.tsx describes,
                  // reintroduced at the call site. StayPassCard below has always read
                  // both names; this one now does too.
                  paymentState={b.payment_state ?? b.payment_status}
                  proofStatus={b.payment_proof_status}
                  // Why the last transfer was turned down. Already on every
                  // booking row BOOKING_COLS returns — it was simply never read
                  // here, so the web offered "Upload a new screenshot" without
                  // ever saying what was wrong with the last one.
                  rejectReason={b.payment_reject_reason}
                  checkIn={b.check_in}
                  checkOut={b.check_out}
                />
                {/* Raise an issue about this stay, or follow one already raised.
                    Renders nothing on a reservation that isn't eligible. */}
                <DisputePanel
                  bookingId={b.id}
                  eligible={eligible.includes(b.id)}
                  existing={disputeByBooking.get(b.id) ?? null}
                />
                {/* QR + link to the public pass — rendered only once the stay is
                    confirmed AND PAID and a code exists (see StayPassCard).
                    Host approval alone mints the code but leaves the booking
                    unpaid, so the payment columns are part of the gate. */}
                <StayPassCard
                  status={b.status}
                  reservationCode={b.reservation_code}
                  origin={origin}
                  // quickin-backend's BOOKING_COLS names the raw rollup
                  // `payment_status`; `payment_state` is the older web API's name
                  // for the same column and is absent from today's payload. Read
                  // both so the gate sees the real value on either shape.
                  paymentState={b.payment_state ?? b.payment_status}
                  proofStatus={b.payment_proof_status}
                  paidAt={b.paid_at}
                />
              </div>

              <div
                className="qk-res-price"
                style={{
                  padding: '18px 22px',
                  textAlign: 'right',
                  alignSelf: 'center',
                }}
              >
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    color: COLORS.burgundy,
                  }}
                >
                  {formatPrice(b.total_price, currency)}
                </div>
                <div style={{ fontSize: 13, color: COLORS.muted }}>{t('total')}</div>
                {isConverted(currency, displayCurrency) && (
                  <div style={{ fontSize: 12.5, color: COLORS.muted, marginTop: 2 }}>
                    {formatDisplayPrice(b.total_price, currency, displayCurrency)}
                    {' · '}
                    {tCurrency('chargedIn', { currency })}
                  </div>
                )}
              </div>
            </article>
              ),
            }
          })}
        />
      )}
    </>
  )
}
