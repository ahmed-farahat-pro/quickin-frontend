'use client'

// The listing card, shared by /explore and the /stays area pages.
import { useLocale, useTranslations } from 'next-intl'
import { MapPin, Star } from 'lucide-react'
import type { Listing } from '@/lib/types'
import { formatDisplayPrice } from '@/lib/currency/display'
import { cardPrice } from '@/lib/card-price'
import { useDisplayCurrency } from '@/components/providers/display-currency-provider'
import { ListingPhoto } from '@/components/listing-photo'
import { iconForPropertyType } from '@/lib/property-types'
import { isRoomPropertyType, roomBathroomOf } from '@/lib/local/listing-room-policy'
import WishlistButton from './wishlist-button'

const COLORS = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  tan: '#EFE6D8',
  ink: '#2A2220',
  muted: '#6B6055',
}

/** Render once per page that shows cards: inline styles can't hold :hover. */
export function ListingCardStyles() {
  return (
    <style>{`
        @keyframes qkFadeUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }

        /* Card hover life. */
        .qk-card { transition: transform .22s ease, box-shadow .22s ease; will-change: transform; min-width: 0; }
        /* Same reason as the host dashboard's card title: a 200-character title
           with no spaces is one word, and a grid item sized by min-content lets
           it widen its track and break the row. Break inside it and clamp. */
        .qk-card-title, .qk-card-loc {
          overflow-wrap: anywhere;
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
          overflow: hidden;
        }
        .qk-card:hover { transform: translateY(-6px); box-shadow: 0 18px 40px rgba(42,34,32,0.16); }
        .qk-card:hover .qk-card-img { transform: scale(1.07); }
        .qk-card-img { transition: transform .5s cubic-bezier(.2,.7,.2,1); }
      `}</style>
  )
}

export function ListingCard({
  listing, saved, index, priority = false,
}: {
  listing: Listing
  saved: boolean
  index: number
  /** Load this photo first. Only where the card is at the top of the page: on /explore
   *  it sits below the search bar and would delay the headline instead. */
  priority?: boolean
}) {
  const t = useTranslations('explorePage')
  const locale = useLocale()
  const TypeIcon = iconForPropertyType(listing.property_type)
  const { currency: displayCurrency } = useDisplayCurrency()
  // A Room reads "Private room · Shared bathroom" instead of the bare type, so a
  // guest never mistakes it for a whole place (lib/local/listing-room-policy.ts).
  const tRoom = useTranslations('roomListing')
  const roomBathroom = isRoomPropertyType(listing.property_type) ? roomBathroomOf(listing.amenities) : null
  const typeLabel = isRoomPropertyType(listing.property_type)
    ? [tRoom('privateRoom'), roomBathroom ? tRoom(roomBathroom === 'private' ? 'privateBathroom' : 'sharedBathroom') : null]
        .filter(Boolean)
        .join(' · ')
    : listing.property_type
  return (
    <a
      href={`/${locale}/explore/${listing.id}`}
      className="qk-card"
      style={{
        display: 'block',
        background: '#fff',
        borderRadius: 22,
        overflow: 'hidden',
        textDecoration: 'none',
        color: 'inherit',
        boxShadow: '0 6px 24px rgba(42,34,32,0.08)',
        border: '1px solid rgba(42,34,32,0.05)',
        cursor: 'pointer',
        animation: `qkFadeUp .5s ease both`,
        animationDelay: `${Math.min(index, 8) * 45}ms`,
      }}
    >
      <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', overflow: 'hidden', background: COLORS.tan }}>
        <ListingPhoto
          src={listing.listing_images[0]?.url}
          alt={listing.title}
          fill
          // The grid is auto-fill, so a card is roughly a third of the page on desktop.
          sizes="(max-width: 440px) 100vw, (max-width: 760px) 50vw, 380px"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          className="qk-card-img"
          style={{ objectFit: 'cover' }}
        />
        {listing.is_guest_favorite && (
          <span
            style={{
              position: 'absolute', top: 14, left: 14,
              background: 'rgba(255,255,255,0.94)', color: COLORS.burgundy,
              fontSize: 12, fontWeight: 600, letterSpacing: '0.01em',
              padding: '6px 12px', borderRadius: 999,
              boxShadow: '0 2px 8px rgba(42,34,32,0.14)',
              display: 'inline-flex', alignItems: 'center', gap: 5,
            }}
          >
            <Star size={12} fill={COLORS.burgundy} /> {t('card.guestFavorite')}
          </span>
        )}
        <span style={{ position: 'absolute', top: 12, right: 12 }}>
          <WishlistButton listingId={listing.id} initialSaved={saved} />
        </span>
      </div>

      <div style={{ padding: '16px 18px 20px' }}>
        <h2 className="qk-card-title" title={listing.title} style={{ margin: 0, fontSize: 17.5, fontWeight: 600, lineHeight: 1.3, color: COLORS.ink }}>
          {listing.title}
        </h2>
        {listing.location && (
          <p style={{ margin: '6px 0 0', fontSize: 13.5, color: COLORS.muted, display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            <MapPin size={13} style={{ flex: '0 0 auto' }} /> <span className="qk-card-loc">{listing.location}</span>
          </p>
        )}
        {listing.property_type && (
          <span
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              marginTop: 10,
              background: COLORS.cream, color: COLORS.ink,
              fontSize: 12, fontWeight: 600,
              padding: '4px 10px', borderRadius: 999,
            }}
          >
            <TypeIcon size={13} strokeWidth={1.8} color={COLORS.burgundy} /> {typeLabel}
          </span>
        )}
        {/* E3: staff-verified host. Inline in the chip row rather than a third
            floating overlay — the photo corners already carry Guest favourite and
            the wishlist button. */}
        {listing.host_verified && (
          <span
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              marginTop: 10, marginLeft: listing.property_type ? 6 : 0,
              background: '#e7f5ec', color: '#177245',
              fontSize: 11, fontWeight: 700,
              padding: '4px 10px', borderRadius: 999,
            }}
          >
            ✓ {t('card.verifiedHost')}
          </span>
        )}
        <p style={{ margin: '12px 0 0', fontSize: 15, color: COLORS.ink }}>
          <span style={{ fontWeight: 700, color: COLORS.burgundy, fontSize: 17 }}>
            {/* The lowest night, not the base rate — see lib/card-price.ts. */}
            {t('card.fromPrice', { price: formatDisplayPrice(cardPrice(listing), listing.currency, displayCurrency) })}
          </span>{' '}
          <span style={{ color: COLORS.muted }}>{t('card.perNight')}</span>
        </p>
      </div>
    </a>
  )
}
