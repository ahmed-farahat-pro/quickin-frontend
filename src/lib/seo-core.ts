// Search-engine rules, as pure functions: which URL is canonical, which area
// pages are worth indexing, and what the structured data says. No imports, so it
// runs under `node --test` (test/unit/seo-core.test.mjs).

/** Mirrors `locales` in src/i18n/config.ts; the unit test fails if they differ. */
export const SEO_LOCALES = ['en', 'ar', 'fr', 'es'] as const
export type SeoLocale = (typeof SEO_LOCALES)[number]

const DEFAULT_LOCALE: SeoLocale = 'en'

/** An area page with fewer stays than this is thin content: it renders, noindexed. */
export const AREA_MIN_LISTINGS = 3

/**
 * Canonical + hreflang for a page that lives at `/<locale><path>`.
 *
 * The locale prefix is not optional. An unprefixed URL answers with a redirect, so
 * a canonical without one points Google at a page that is not there.
 *
 * `available` is the set of languages the page is really written in. Asked for any
 * other one, the canonical is the English page, because the content is the same.
 */
export function localizedAlternates(
  path: string,
  locale: string,
  available: readonly SeoLocale[] = SEO_LOCALES,
): { canonical: string; languages?: Record<string, string> } {
  const own = available.find((l) => l === locale) ?? DEFAULT_LOCALE
  const canonical = `/${own}${path}`
  if (available.length < 2) return { canonical }
  return {
    canonical,
    languages: {
      ...Object.fromEntries(available.map((l) => [l, `/${l}${path}`])),
      'x-default': `/${DEFAULT_LOCALE}${path}`,
    },
  }
}

/**
 * Serialise structured data for a <script> tag. Listing titles and descriptions are
 * typed by hosts, so `<` is escaped: otherwise a `</script>` in one would end the
 * tag and run whatever followed it.
 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

// --- Area pages --------------------------------------------------------------

export interface AreaNode {
  slug: string
  name: string
  name_ar: string | null
  count: number
}
export interface RegionNode extends AreaNode {
  sub_areas: (AreaNode & { id: string })[]
  /** Host-typed area rather than a curated one. */
  custom?: boolean
}

export interface AreaRef {
  path: string
  region: RegionNode
  area: RegionNode['sub_areas'][number] | null
  count: number
}

/** 'other' collects unrelated places, so nobody searches for it. */
const isRealArea = (slug: string) => slug !== 'other'

export function areaPath(regionSlug: string, areaSlug?: string | null): string {
  const base = `/stays/${encodeURIComponent(regionSlug)}`
  return areaSlug ? `${base}/${encodeURIComponent(areaSlug)}` : base
}

/** Resolve a URL to its region and sub-area, or null when either is unknown. */
export function findArea(
  regions: readonly RegionNode[],
  regionSlug: string,
  areaSlug?: string,
): AreaRef | null {
  const region = regions.find((r) => r.slug === regionSlug && !r.custom && isRealArea(r.slug))
  if (!region) return null
  if (!areaSlug) return { path: areaPath(region.slug), region, area: null, count: region.count }
  const area = region.sub_areas.find((a) => a.slug === areaSlug && isRealArea(a.slug))
  if (!area) return null
  return { path: areaPath(region.slug, area.slug), region, area, count: area.count }
}

/** Every area page worth indexing: regions first, each followed by its sub-areas. */
export function indexableAreas(regions: readonly RegionNode[]): AreaRef[] {
  return regions.flatMap((r) => {
    const own = findArea(regions, r.slug)
    if (!own) return []
    return [own, ...r.sub_areas.map((a) => findArea(regions, r.slug, a.slug))]
      .filter((x): x is AreaRef => !!x && x.count >= AREA_MIN_LISTINGS)
  })
}

export function placeLabel(place: { name: string; name_ar: string | null }, locale: string): string {
  return (locale === 'ar' && place.name_ar) || place.name
}

/** Lowest and highest nightly price, or null when the stays mix currencies. */
export function priceRange(
  stays: readonly { price: number; currency: string }[],
): { min: number; max: number; currency: string } | null {
  if (!stays.length || stays.some((s) => s.currency !== stays[0].currency)) return null
  const prices = stays.map((s) => s.price)
  return { min: Math.min(...prices), max: Math.max(...prices), currency: stays[0].currency }
}

// --- Structured data ---------------------------------------------------------

export function breadcrumbJsonLd(items: readonly { name: string; url: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  }
}

/** Our amenity names → the ones Google documents for VacationRental. */
const AMENITIES: Readonly<Record<string, string>> = {
  'pool': 'pool',
  'kitchen': 'kitchen',
  'air conditioning': 'ac',
  'wifi': 'wifi',
  'wi-fi': 'wifi',
  'tv': 'tv',
}

export interface RentalInput {
  id: string
  url: string
  title: string
  description: string | null
  country: string | null
  region: string | null
  locality: string | null
  /** Must ALREADY be coarsened (approxLatLng): this is published in the page. */
  approx: { lat: number; lng: number } | null
  images: readonly string[]
  maxGuests: number | null
  bedrooms: number | null
  beds: number | null
  bathrooms: number | null
  isRoom: boolean
  checkIn: string
  checkOut: string
  amenities: readonly string[]
  rating: number
  reviewCount: number
}

/**
 * schema.org VacationRental, or null when a property Google requires is missing —
 * invalid markup is reported as an error, absent markup is not.
 *
 * The street address is never included: the page only shows an approximate area.
 */
export function vacationRentalJsonLd(l: RentalInput): Record<string, unknown> | null {
  if (!l.approx || !l.images.length || !l.maxGuests) return null
  const amenityNames = [...new Set(l.amenities.map((a) => AMENITIES[a.trim().toLowerCase()]).filter(Boolean))]
  return {
    '@context': 'https://schema.org',
    '@type': 'VacationRental',
    identifier: l.id,
    name: l.title,
    url: l.url,
    ...(l.description?.trim() ? { description: l.description.trim() } : {}),
    image: [...l.images],
    latitude: l.approx.lat,
    longitude: l.approx.lng,
    address: {
      '@type': 'PostalAddress',
      ...(l.country ? { addressCountry: l.country === 'Egypt' ? 'EG' : l.country } : {}),
      ...(l.region ? { addressRegion: l.region } : {}),
      ...(l.locality ? { addressLocality: l.locality } : {}),
    },
    checkinTime: l.checkIn,
    checkoutTime: l.checkOut,
    containsPlace: {
      '@type': 'Accommodation',
      additionalType: l.isRoom ? 'PrivateRoom' : 'EntirePlace',
      occupancy: { '@type': 'QuantitativeValue', value: l.maxGuests },
      ...(l.bedrooms != null ? { numberOfBedrooms: l.bedrooms } : {}),
      ...(l.bathrooms != null ? { numberOfBathroomsTotal: l.bathrooms } : {}),
      ...(l.beds ? { bed: [{ '@type': 'BedDetails', numberOfBeds: l.beds }] } : {}),
      ...(amenityNames.length
        ? {
            amenityFeature: amenityNames.map((name) => ({
              '@type': 'LocationFeatureSpecification', name, value: true,
            })),
          }
        : {}),
    },
    // Only real reviews: a rating with none behind it breaks Google's rules.
    ...(l.reviewCount > 0
      ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: l.rating, reviewCount: l.reviewCount } }
      : {}),
  }
}
