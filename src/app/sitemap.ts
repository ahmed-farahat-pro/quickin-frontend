import { MetadataRoute } from 'next'
import { backendFetchPublic } from '@/lib/backend'
import type { Listing } from '@/lib/types'
import { absoluteUrl, fetchDestinations } from '@/lib/seo'
import { indexableAreas, localizedAlternates, SEO_LOCALES, type RegionNode, type SeoLocale } from '@/lib/seo-core'

// The sitemap reads the SAME source the browse page does — /api/local/listings
// already filters to is_published + approval_status='approved', so an unapproved
// or unpublished listing can never leak into the sitemap.
//
// Every URL carries its locale prefix. An unprefixed one answers with a redirect,
// and Google does not index a redirect.
export const revalidate = 3600

/** One entry per language the page is written in, each listing its translations. */
function entries(path: string, available: readonly SeoLocale[] = SEO_LOCALES, lastModified?: Date): MetadataRoute.Sitemap {
  return available.map((locale) => {
    const { canonical, languages } = localizedAlternates(path, locale, available)
    return {
      url: absoluteUrl(canonical),
      ...(lastModified ? { lastModified } : {}),
      ...(languages
        ? { alternates: { languages: Object.fromEntries(Object.entries(languages).map(([l, p]) => [l, absoluteUrl(p)])) } }
        : {}),
    }
  })
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A sitemap that throws fails the whole route, so a backend hiccup must degrade
  // to the static pages rather than 500.
  const [listings, regions] = await Promise.all([
    backendFetchPublic<Listing[]>('/api/local/listings', []),
    fetchDestinations().catch((err): RegionNode[] => {
      console.error('sitemap: could not read destinations —', err)
      return []
    }),
  ])

  return [
    ...['/explore', '/host', '/links', '/signup'].flatMap((p) => entries(p)),
    ...indexableAreas(regions).flatMap((a) => entries(a.path)),
    ...listings.flatMap((l) =>
      entries(`/explore/${l.id}`, SEO_LOCALES, l.created_at ? new Date(l.created_at) : undefined)),
    ...entries('/terms', ['en', 'ar']),
    ...['/about', '/contact', '/privacy'].flatMap((p) => entries(p, ['en'])),
  ]
}
