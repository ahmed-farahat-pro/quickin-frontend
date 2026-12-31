// Local listing detail (no Supabase, no auth) — boutique stay view.
import type { Metadata } from 'next'
import type { Listing, Review } from '@/lib/types'
import { viewer, backendFetchOr, backendFetch } from '@/lib/backend'
import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { localeToBcp47, type Locale } from '@/i18n/config'
import { DEFAULT_CHECK_IN_TIME, DEFAULT_CHECK_OUT_TIME, formatCheckTime } from '@/lib/local/check-times-core'
import ReservePanel from './reserve-panel'
import RoomNotice from '@/components/room-notice'
import { isRoomPropertyType, roomBathroomOf } from '@/lib/local/listing-room-policy'
import ListingComments from '@/components/listing-comments'
import type { ListingCommentsResponse } from '@/lib/local/listing-comments-ui-core'
import ListingLocationMap from './listing-location-map-client'
import WishlistButton from '../wishlist-button'
import PhotoGallery from './photo-gallery'
import { approxLatLng } from '@/lib/geo'
import { cardPrice } from '@/lib/card-price'
import { formatPrice } from '@/lib/utils'
import { propertyTypeKey } from '@/lib/property-types'
import { absoluteUrl, fetchDestinations, JsonLd, pageMetadata } from '@/lib/seo'
import { areaPath, breadcrumbJsonLd, placeLabel, vacationRentalJsonLd } from '@/lib/seo-core'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const t = await getTranslations('listingPage')
  const listing = await backendFetchOr<Listing | null>(`/api/local/listings/${id}`, null)

  if (!listing) {
    return {
      title: t('meta.notFoundTitle'),
      description: t('meta.notFoundDescription'),
      robots: { index: false, follow: true },
    }
  }

  const { place, type } = await describeListing(listing)
  const locale = await getLocale()
  const price = formatPrice(cardPrice(listing), listing.currency)
  // Hosts often write the same short title on several units ("Chalet in Maraqia"),
  // so the search title adds what the unit is and where.
  const title = place
    ? t('meta.seoTitle', { title: listing.title, type, beds: listing.bedrooms ?? 0, place })
    : listing.title
  const facts = place ? t('meta.descriptionWithPlace', { type, place, price }) : t('meta.description', { type, price })
  const cover = listing.listing_images[0]?.url
  return pageMetadata({
    path: `/explore/${listing.id}`,
    locale,
    title,
    description: `${facts} ${listing.description?.trim() ?? ''}`.trim().slice(0, 160),
    socialTitle: `${listing.title} | Quick In`,
    image: cover ? { url: cover, alt: listing.title } : undefined,
  })
}

/** The listing's place and type, in the reader's language. The curated names, not
 *  `location`: that is whatever the host or the map typed, often a full address. */
async function describeListing(listing: Listing) {
  const [locale, tTypes, regions] = await Promise.all([
    getLocale(),
    getTranslations('hostPage.create.propertyTypes'),
    fetchDestinations().catch(() => []),
  ])
  const region = regions.find((r) => r.name === listing.region) ?? null
  const area = region?.sub_areas.find((a) => a.id === listing.resort_id) ?? null
  const regionName = region ? placeLabel(region, locale) : listing.region
  const areaName = area ? placeLabel(area, locale) : listing.resort
  const typeKey = propertyTypeKey(listing.property_type)
  const tMeta = await getTranslations('listingPage')
  return {
    region,
    regionName,
    place: [areaName, regionName].filter(Boolean).join(locale === 'ar' ? '، ' : ', '),
    type: typeKey ? tTypes(typeKey) : tMeta('meta.stay'),
  }
}

const COLORS = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  tan: '#EFE6D8',
  ink: '#2A2220',
  muted: '#6B6055',
}

function Spec({ label, value }: { label: string; value: number | string | null }) {
  if (value == null) return null
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        minWidth: 84,
      }}
    >
      <span style={{ fontSize: 20, fontWeight: 700, color: COLORS.ink }}>
        {value}
      </span>
      <span style={{ fontSize: 13, color: COLORS.muted }}>{label}</span>
    </div>
  )
}

export default async function ListingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const t = await getTranslations('listingPage')
  const tHost = await getTranslations('hostProfile')
  const bcp47 = localeToBcp47((await getLocale()) as Locale)
  const listing = await backendFetch<Listing | null>(`/api/local/listings/${id}`, { allow404: true })
  if (!listing) notFound()

  // A Room listing is one private room in a shared home — say so plainly, on the
  // page and again in the booking review (lib/local/listing-room-policy.ts).
  const tRoom = await getTranslations('roomListing')
  const roomBathroom = isRoomPropertyType(listing.property_type) ? roomBathroomOf(listing.amenities) : null
  const roomNotice = isRoomPropertyType(listing.property_type)
    ? {
        text: tRoom('notice'),
        detail: roomBathroom ? tRoom(roomBathroom === 'private' ? 'privateBathroomNote' : 'sharedBathroomNote') : null,
      }
    : null
  const roomLabel = isRoomPropertyType(listing.property_type)
    ? [tRoom('privateRoom'), roomBathroom ? tRoom(roomBathroom === 'private' ? 'privateBathroom' : 'sharedBathroom') : null]
        .filter(Boolean)
        .join(' · ')
    : null

  // Resolve the viewer: the owner gets an ownership view (no self-booking; they
  // answer questions rather than ask them) and the heart reflects their saved state.
  const me = await viewer()
  const isOwner = !!me && me.id === listing.host_id
  // A pending / rejected listing (under moderation) is not public — only its owner
  // can open it by direct link. Everyone else gets a 404, same as a hidden listing.
  if (listing.approval_status && listing.approval_status !== 'approved' && !isOwner) notFound()
  const isSaved = me
    ? (await backendFetchOr<{ listingIds: string[] }>('/api/local/wishlist', { listingIds: [] })).listingIds.includes(listing.id)
    : false

  // A reviews failure must never crash the stay page — fall back to none.
  // Questions & comments load alongside: forwarded cookies make `mine` / `is_host` /
  // `can_comment` right on first paint, and null (the load failed) lets the section
  // retry in the browser rather than claim there are no questions.
  const [{ reviews }, comments] = await Promise.all([
    backendFetchOr<{ reviews: Review[] }>(`/api/local/listings/${listing.id}/reviews`, { reviews: [] }),
    backendFetchOr<ListingCommentsResponse | null>(`/api/local/listings/${listing.id}/comments`, null),
  ])
  const avgRating = reviews.length
    ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1)
    : null

  const images = listing.listing_images

  const locale = await getLocale()
  const { region, regionName } = await describeListing(listing)
  const pageUrl = absoluteUrl(`/${locale}/explore/${listing.id}`)
  const regionHref = region && region.count > 0 && !region.custom ? `/${locale}${areaPath(region.slug)}` : null
  const rental = vacationRentalJsonLd({
    id: listing.id,
    url: pageUrl,
    title: listing.title,
    description: listing.description,
    country: listing.country,
    region: listing.region,
    locality: listing.resort ?? null,
    approx: typeof listing.lat === 'number' && typeof listing.lng === 'number' ? approxLatLng(listing.lat, listing.lng) : null,
    images: images.map((i) => i.url),
    maxGuests: listing.max_guests,
    bedrooms: listing.bedrooms,
    beds: listing.beds,
    bathrooms: listing.bathrooms,
    isRoom: isRoomPropertyType(listing.property_type),
    checkIn: listing.check_in_time || DEFAULT_CHECK_IN_TIME,
    checkOut: listing.check_out_time || DEFAULT_CHECK_OUT_TIME,
    amenities: listing.amenities ?? [],
    rating: Number(avgRating ?? 0),
    reviewCount: reviews.length,
  })

  return (
    <main
      style={{
        minHeight: '100vh',
        background: COLORS.cream,
        color: COLORS.ink,
        fontFamily:
          '"DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif',
      }}
    >
      {rental && <JsonLd data={rental} />}
      <JsonLd
        data={breadcrumbJsonLd([
          { name: t('allStays'), url: absoluteUrl(`/${locale}/explore`) },
          ...(regionHref ? [{ name: regionName ?? '', url: absoluteUrl(regionHref) }] : []),
          { name: listing.title, url: pageUrl },
        ])}
      />
      {/* On phones the details + reserve panel stack into one column and the
          sticky panel becomes static. Inline styles can't hold media queries. */}
      <style>{`
        @media (max-width: 760px) {
          .qk-detail-grid {
            grid-template-columns: 1fr !important;
          }
          .qk-detail-aside {
            position: static !important;
            top: auto !important;
          }
        }
        .qk-host-card { transition: box-shadow .2s ease, transform .2s ease; }
        .qk-host-card:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(42,34,32,0.12); }
      `}</style>

      <div style={{ maxWidth: 1040, margin: '0 auto', padding: '28px 24px 72px' }}>
        {/* Back link */}
        <a
          href={`/${locale}/explore`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 14,
            fontWeight: 600,
            color: COLORS.burgundy,
            textDecoration: 'none',
            marginBottom: 22,
          }}
        >
          <span style={{ fontSize: 18, lineHeight: 1 }}>&larr;</span>
          {t('backToExplore')}
        </a>
        {regionHref && (
          <a
            href={regionHref}
            style={{ marginInlineStart: 18, fontSize: 14, fontWeight: 600, color: COLORS.muted }}
          >
            {t('moreInRegion', { region: regionName ?? '' })}
          </a>
        )}

        {/* Only the owner can be standing here looking at an unpublished listing —
            the backend 404s it for everyone else — so this needs no isOwner check
            of its own. Worth saying plainly: the page otherwise renders exactly as
            it does when live, and a host who deactivated yesterday would have no
            way to tell their listing is dark. */}
        {listing.is_published === false && (
          <div
            role="status"
            style={{
              margin: '0 0 22px',
              padding: '12px 16px',
              borderRadius: 14,
              background: '#fff',
              border: '1px solid rgba(42,34,32,0.12)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 700, color: COLORS.ink }}>
              {t('hiddenPreview.title')}
            </span>
            <span style={{ fontSize: 13.5, color: COLORS.muted, flex: '1 1 240px' }}>
              {t('hiddenPreview.body')}
            </span>
            <a
              href="/host"
              style={{
                fontSize: 13.5,
                fontWeight: 700,
                color: COLORS.burgundy,
                textDecoration: 'none',
                whiteSpace: 'nowrap',
              }}
            >
              {t('hiddenPreview.manage')} &rarr;
            </a>
          </div>
        )}

        {/* Photos — clickable hero + thumbnail strip opening a lightbox */}
        <PhotoGallery images={images} title={listing.title} />

        {/* Title + location */}
        <div style={{ marginTop: 34 }}>
          {listing.is_guest_favorite && (
            <span
              style={{
                display: 'inline-block',
                background: COLORS.tan,
                color: COLORS.burgundy,
                fontSize: 12,
                fontWeight: 600,
                padding: '5px 12px',
                borderRadius: 999,
                marginBottom: 12,
              }}
            >
              ★ {t('guestFavorite')}
            </span>
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <h1
              style={{
                margin: 0,
                fontFamily:
                  '"Playfair Display", Georgia, "Times New Roman", serif',
                fontSize: 'clamp(28px, 4.5vw, 42px)',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                lineHeight: 1.15,
                color: COLORS.burgundy,
              }}
            >
              {listing.title}
            </h1>
            <span style={{ flex: '0 0 auto', marginTop: 6 }}>
              <WishlistButton listingId={listing.id} initialSaved={isSaved} />
            </span>
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 16, color: COLORS.muted }}>
            {[listing.location, listing.country].filter(Boolean).join(', ')}
            {roomLabel ? ` · ${roomLabel}` : listing.property_type ? ` · ${listing.property_type}` : ''}
          </p>
          {roomNotice && <RoomNotice text={roomNotice.text} detail={roomNotice.detail} style={{ marginTop: 14 }} />}

          {/* Host card — click through to the host's public profile (all their stays + reviews). */}
          {listing.host_name && (
            <a
              href={`/${locale}/hosts/${listing.host_id}`}
              className="qk-host-card"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                marginTop: 18,
                padding: '12px 16px',
                background: '#fff',
                border: '1px solid rgba(42,34,32,0.06)',
                borderRadius: 16,
                boxShadow: '0 4px 16px rgba(42,34,32,0.06)',
                width: 'fit-content',
                textDecoration: 'none',
                color: 'inherit',
                cursor: 'pointer',
              }}
            >
              {listing.host_avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={listing.host_avatar}
                  alt={listing.host_name}
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 999,
                    objectFit: 'cover',
                    background: COLORS.tan,
                  }}
                />
              ) : (
                <span
                  aria-hidden="true"
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 999,
                    background: COLORS.tan,
                    color: COLORS.burgundy,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 18,
                  }}
                >
                  {listing.host_name.trim().charAt(0).toUpperCase()}
                </span>
              )}
              <div>
                <div style={{ fontSize: 12, color: COLORS.muted, fontWeight: 600 }}>
                  {t('hostedBy')}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: COLORS.ink }}>
                    {listing.host_company?.trim() || listing.host_name}
                  </span>
                  {(listing.host_type === 'company' || listing.host_type === 'brokerage') && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: '0.03em',
                        textTransform: 'uppercase',
                        color: COLORS.burgundy,
                        background: COLORS.tan,
                        borderRadius: 999,
                        padding: '3px 9px',
                      }}
                    >
                      {t(`hostType.${listing.host_type}`)}
                    </span>
                  )}
                  {/* E3: staff-verified ID. Same pill as the host profile page so the
                      badge reads identically wherever a guest meets this host. */}
                  {listing.host_verified && (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        background: '#e7f5ec',
                        color: '#177245',
                        fontSize: 12.5,
                        fontWeight: 700,
                        padding: '4px 12px',
                        borderRadius: 999,
                      }}
                    >
                      ✓ {t('verifiedHost')}
                    </span>
                  )}
                </div>
              </div>
              <span
                style={{
                  marginInlineStart: 8,
                  color: COLORS.burgundy,
                  fontWeight: 700,
                  fontSize: 13,
                  whiteSpace: 'nowrap',
                }}
              >
                {tHost('viewProfile')} →
              </span>
            </a>
          )}

          {/* Owner sees an ownership badge; everyone else is pointed at the public
              questions below (host ⇄ guest messaging was removed 2026-10-02). */}
          {isOwner ? (
            <div style={{ marginTop: 14 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  background: COLORS.tan,
                  color: COLORS.burgundy,
                  fontSize: 13,
                  fontWeight: 700,
                  padding: '7px 14px',
                  borderRadius: 999,
                }}
              >
                ★ {t('owner.badge')}
              </span>
            </div>
          ) : listing.host_id ? (
            <div style={{ marginTop: 14 }}>
              <a
                href="#comments"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  background: '#fff',
                  color: COLORS.burgundy,
                  border: `1px solid ${COLORS.burgundy}`,
                  borderRadius: 999,
                  padding: '10px 18px',
                  fontWeight: 700,
                  fontSize: 14,
                  textDecoration: 'none',
                }}
              >
                {t('askQuestion')}
              </a>
            </div>
          ) : null}
        </div>

        {/* Two-column: details + price card */}
        <div
          className="qk-detail-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(260px, 320px)',
            gap: 36,
            marginTop: 30,
            alignItems: 'start',
          }}
        >
          <div>
            {/* Specs row */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 28,
                padding: '20px 0 24px',
                borderTop: `1px solid rgba(42,34,32,0.10)`,
                borderBottom: `1px solid rgba(42,34,32,0.10)`,
              }}
            >
              <Spec label={t('specs.guests')} value={listing.max_guests} />
              <Spec label={t('specs.bedrooms')} value={listing.bedrooms} />
              <Spec label={t('specs.beds')} value={listing.beds} />
              <Spec label={t('specs.baths')} value={listing.bathrooms} />
              <Spec
                label={t('specs.checkIn')}
                value={formatCheckTime(listing.check_in_time, bcp47, DEFAULT_CHECK_IN_TIME)}
              />
              <Spec
                label={t('specs.checkOut')}
                value={formatCheckTime(listing.check_out_time, bcp47, DEFAULT_CHECK_OUT_TIME)}
              />
            </div>

            {/* Description */}
            {listing.description && (
              <div style={{ marginTop: 26 }}>
                <h2
                  style={{
                    margin: '0 0 10px',
                    fontSize: 19,
                    fontWeight: 700,
                    color: COLORS.ink,
                  }}
                >
                  {t('aboutThisStay')}
                </h2>
                <p
                  style={{
                    margin: 0,
                    fontSize: 16,
                    lineHeight: 1.7,
                    color: COLORS.ink,
                  }}
                >
                  {listing.description}
                </p>
              </div>
            )}

            {/* Approximate location — a circle over a coarsened point, not a pin */}
            {typeof listing.lat === 'number' && typeof listing.lng === 'number' && (
              <div style={{ marginTop: 26 }}>
                <h2 style={{ margin: '0 0 10px', fontSize: 19, fontWeight: 700, color: COLORS.ink }}>
                  {t('whereYoullBe')}
                </h2>
                <ListingLocationMap lat={listing.lat} lng={listing.lng} />
                <p style={{ margin: '8px 0 0', fontSize: 13, color: COLORS.muted }}>
                  {t('approxLocation')}
                </p>
              </div>
            )}

            {/* Guest reviews — anchored at #reviews, which is where new-review
                notifications to the host link. */}
            <div id="reviews" style={{ marginTop: 26, scrollMarginTop: 24 }}>
              <h2 style={{ margin: '0 0 12px', fontSize: 19, fontWeight: 700, color: COLORS.ink }}>
                {avgRating ? `★ ${avgRating} · ` : ''}
                {reviews.length ? t('reviewsWithCount', { count: reviews.length }) : t('reviews')}
              </h2>
              {reviews.length === 0 ? (
                <p style={{ margin: 0, fontSize: 15, color: COLORS.muted }}>
                  {t('noReviews')}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {reviews.map((r, i) => (
                    <div key={i} style={{ background: '#fff', border: '1px solid rgba(42,34,32,0.06)', borderRadius: 14, padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <strong style={{ fontSize: 14.5, color: COLORS.ink }}>{r.reviewer_name || t('guest')}</strong>
                        <span style={{ fontSize: 13 }}>
                          <span style={{ color: '#f5a623' }}>{'★'.repeat(r.rating)}</span>
                          <span style={{ color: '#d8d2c8' }}>{'★'.repeat(5 - r.rating)}</span>
                        </span>
                        {r.created_at && <span style={{ fontSize: 12, color: COLORS.muted, marginLeft: 'auto' }}>{r.created_at}</span>}
                      </div>
                      {r.comment && <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: COLORS.ink }}>{r.comment}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Questions & comments — public Q&A, below reviews. Anchored at
                #comments, which is where comment notifications link. */}
            <ListingComments listingId={listing.id} initial={comments} signedIn={!!me} />
          </div>

          {/* Reserve panel */}
          <aside
            className="qk-detail-aside"
            style={{
              background: '#fff',
              borderRadius: 22,
              border: `1px solid rgba(42,34,32,0.06)`,
              boxShadow: '0 8px 28px rgba(42,34,32,0.10)',
              padding: '24px 24px 26px',
              position: 'sticky',
              top: 24,
            }}
          >
            {isOwner ? (
              <div>
                <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700, color: COLORS.burgundy }}>
                  {t('owner.badge')}
                </h2>
                <p style={{ margin: '0 0 18px', fontSize: 14, color: COLORS.muted, lineHeight: 1.5 }}>
                  {t('owner.hint')}
                </p>
                <a
                  href={`/host/${listing.id}/edit`}
                  style={{
                    display: 'block',
                    textAlign: 'center',
                    color: '#fff',
                    background: COLORS.burgundy,
                    textDecoration: 'none',
                    fontWeight: 700,
                    fontSize: 15,
                    padding: '12px 16px',
                    borderRadius: 14,
                  }}
                >
                  {t('owner.edit')}
                </a>
                <a
                  href="/host"
                  style={{
                    display: 'block',
                    textAlign: 'center',
                    color: COLORS.burgundy,
                    textDecoration: 'none',
                    fontWeight: 700,
                    fontSize: 14,
                    padding: '11px 16px',
                    marginTop: 10,
                  }}
                >
                  {t('owner.manage')} →
                </a>
              </div>
            ) : (
              <ReservePanel
                listingId={listing.id}
                pricePerNight={listing.price_per_night}
                weekendPrice={listing.weekend_price}
                weekendDays={listing.weekend_days}
                monthlyWeekendPrices={listing.monthly_weekend_prices}
                weeklyDiscount={listing.weekly_discount}
                monthlyDiscount={listing.monthly_discount}
                currency={listing.currency}
                maxGuests={listing.max_guests}
                title={listing.title}
                coverUrl={images[0]?.url ?? null}
                hostName={listing.host_name ?? null}
                roomNotice={roomNotice}
              />
            )}
            {listing.listing_code && (
              <div
                style={{
                  marginTop: 20,
                  paddingTop: 18,
                  borderTop: `1px solid rgba(42,34,32,0.10)`,
                  fontSize: 13,
                  color: COLORS.muted,
                }}
              >
                {t('listingCode')}{' '}
                <span
                  style={{
                    fontFamily:
                      '"Geist Mono", ui-monospace, SFMono-Regular, monospace',
                    fontWeight: 600,
                    color: COLORS.ink,
                  }}
                >
                  {listing.listing_code}
                </span>
              </div>
            )}
          </aside>
        </div>
      </div>
    </main>
  )
}
