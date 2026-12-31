// The body and metadata shared by /stays/[region] and /stays/[region]/[area]: a
// page per place people actually search for ("chalets for rent in Ain Sokhna").
// Every sentence is built from live listings, so none can promise stock we lack.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import type { Listing } from '@/lib/types'
import { BACKEND_URL, viewerChrome } from '@/lib/backend'
import { cardPrice } from '@/lib/card-price'
import { formatPrice } from '@/lib/utils'
import { absoluteUrl, fetchDestinations, JsonLd, pageMetadata } from '@/lib/seo'
import {
  AREA_MIN_LISTINGS, breadcrumbJsonLd, findArea, indexableAreas, placeLabel, priceRange,
} from '@/lib/seo-core'
import { PageFrame, Panel, EmptyPanel, FRAME_COLORS } from '@/components/layout/page-frame'
import { ListingCard, ListingCardStyles } from '../explore/listing-card'

/** Throws on failure (see fetchDestinations): "no stays" must mean no stays. */
async function fetchStays(region: string, area?: string): Promise<Listing[]> {
  const query = new URLSearchParams({ region, ...(area ? { area } : {}) })
  const res = await fetch(`${BACKEND_URL}/api/local/listings?${query}`, { next: { revalidate: 300 } })
  if (!res.ok) throw new Error(`Backend ${res.status} for area listings`)
  return (await res.json()) as Listing[]
}

async function load(regionSlug: string, areaSlug?: string) {
  const [regions, locale, t] = await Promise.all([fetchDestinations(), getLocale(), getTranslations('areaPage')])
  const ref = findArea(regions, regionSlug, areaSlug)
  if (!ref) notFound()
  const stays = await fetchStays(ref.region.name, ref.area?.slug)
  const regionName = placeLabel(ref.region, locale)
  const place = ref.area ? t('placeInRegion', { area: placeLabel(ref.area, locale), region: regionName }) : regionName
  const range = priceRange(stays.map((s) => ({ price: cardPrice(s), currency: s.currency })))
  return { regions, locale, t, ref, stays, regionName, place, range }
}

export async function areaMetadata(regionSlug: string, areaSlug?: string): Promise<Metadata> {
  const { locale, t, ref, stays, place, range } = await load(regionSlug, areaSlug)
  const cover = stays[0]?.listing_images[0]?.url
  return pageMetadata({
    path: ref.path,
    locale,
    title: t('meta.title', { place }),
    description: range
      ? t('meta.descriptionWithPrice', { place, count: stays.length, price: formatPrice(range.min, range.currency) })
      : t('meta.description', { place }),
    image: cover ? { url: cover, alt: place } : undefined,
    index: stays.length >= AREA_MIN_LISTINGS,
  })
}

export async function AreaPage({ regionSlug, areaSlug }: { regionSlug: string; areaSlug?: string }) {
  const [{ regions, locale, t, ref, stays, regionName, place, range }, { savedIds }] = await Promise.all([
    load(regionSlug, areaSlug),
    viewerChrome(),
  ])
  const saved = new Set(savedIds)
  const href = (path: string) => `/${locale}${path}`
  const trail = [
    { name: t('allStays'), path: '/explore' },
    { name: regionName, path: `/stays/${ref.region.slug}` },
    ...(ref.area ? [{ name: placeLabel(ref.area, locale), path: ref.path }] : []),
  ]
  const others = indexableAreas(regions).filter((a) => a.path !== ref.path)
  const maxGuests = Math.max(0, ...stays.map((s) => s.max_guests ?? 0))
  const faqs = [
    ...(range
      ? [{
          q: t('faq.priceQ', { place }),
          a: range.min === range.max
            ? t('faq.priceOne', { min: formatPrice(range.min, range.currency) })
            : t('faq.priceA', { min: formatPrice(range.min, range.currency), max: formatPrice(range.max, range.currency) }),
        }]
      : []),
    ...(maxGuests > 0 ? [{ q: t('faq.guestsQ', { place }), a: t('faq.guestsA', { count: maxGuests }) }] : []),
    { q: t('faq.bookQ'), a: t('faq.bookA') },
  ]

  return (
    <PageFrame
      title={t('title', { place })}
      subtitle={stays.length > 0 ? t('subtitle', { count: stays.length, place }) : undefined}
      backLinks={[{ href: href('/explore'), label: t('allStays') }]}
      maxWidth={1200}
    >
      <JsonLd data={breadcrumbJsonLd(trail.map((c) => ({ name: c.name, url: absoluteUrl(href(c.path)) })))} />
      <ListingCardStyles />

      {stays.length === 0 ? (
        <EmptyPanel title={t('empty', { place })} cta={{ href: href('/explore'), label: t('allStays') }} />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: 28 }}>
          {stays.map((listing, i) => (
            <ListingCard key={listing.id} listing={listing} saved={saved.has(listing.id)} index={i} priority={i === 0} />
          ))}
        </div>
      )}

      {stays.length > 0 && (
        <section style={{ marginTop: 48 }}>
          <h2 style={{ fontSize: 22, color: FRAME_COLORS.burgundy, margin: '0 0 14px' }}>{t('faq.heading')}</h2>
          <Panel>
            {faqs.map((f, i) => (
              <div key={f.q} style={{ marginTop: i ? 20 : 0 }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{f.q}</h3>
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, color: FRAME_COLORS.muted }}>{f.a}</p>
              </div>
            ))}
          </Panel>
        </section>
      )}

      {others.length > 0 && (
        <nav aria-label={t('more')} style={{ marginTop: 40 }}>
          <h2 style={{ fontSize: 22, color: FRAME_COLORS.burgundy, margin: '0 0 14px' }}>{t('more')}</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {others.map((a) => (
              <a
                key={a.path}
                href={href(a.path)}
                style={{
                  padding: '9px 16px', borderRadius: 999, background: '#fff', fontSize: 14, fontWeight: 600,
                  color: FRAME_COLORS.ink, textDecoration: 'none', border: `1px solid ${FRAME_COLORS.tan}`,
                }}
              >
                {placeLabel(a.area ?? a.region, locale)} ({a.count})
              </a>
            ))}
          </div>
        </nav>
      )}
    </PageFrame>
  )
}
