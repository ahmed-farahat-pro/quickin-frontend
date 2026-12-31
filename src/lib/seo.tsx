// The Next-side half of seo-core.ts: page metadata, the JSON-LD tag, destinations.
import type { Metadata } from 'next'
import { BACKEND_URL } from '@/lib/backend'
import { getBaseUrl } from '@/lib/utils'
import { CONTACT_EMAIL, CONTACT_PHONES } from '@/lib/contact'
import { SOCIAL_LINKS } from '@/lib/social'
import { jsonLdString, localizedAlternates, type RegionNode, type SeoLocale } from '@/lib/seo-core'

const OG_LOCALE: Record<SeoLocale, string> = { en: 'en_US', ar: 'ar_EG', fr: 'fr_FR', es: 'es_ES' }

const DEFAULT_IMAGE = { url: '/logo.png', width: 700, height: 454, alt: 'Quick In' }

/** Title, description, canonical, hreflang and share tags for one public page. */
export function pageMetadata({
  path, locale, title, description, available, image, socialTitle = title, index = true,
}: {
  /** Without the locale prefix: '/about'. */
  path: string
  locale: string
  title: string
  description: string
  /** Languages the page is really written in. Default: all of them. */
  available?: readonly SeoLocale[]
  image?: { url: string; alt: string }
  socialTitle?: string
  index?: boolean
}): Metadata {
  const alternates = localizedAlternates(path, locale, available)
  const images = [image ?? DEFAULT_IMAGE]
  return {
    title,
    description,
    alternates,
    ...(index ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      title: socialTitle,
      description,
      url: alternates.canonical,
      type: 'website',
      siteName: 'Quick In',
      locale: OG_LOCALE[locale as SeoLocale] ?? OG_LOCALE.en,
      images,
    },
    twitter: { card: 'summary_large_image', title: socialTitle, description, images: images.map((i) => i.url) },
  }
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />
}

export const absoluteUrl = (path: string) => `${getBaseUrl()}${path}`

export function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${getBaseUrl()}/#organization`,
        name: 'Quick In',
        alternateName: 'كويك إن',
        url: getBaseUrl(),
        logo: absoluteUrl('/logo-icon.png'),
        email: CONTACT_EMAIL,
        telephone: CONTACT_PHONES[0].href.replace('tel:', ''),
        sameAs: SOCIAL_LINKS.map((s) => s.url),
      },
      {
        '@type': 'WebSite',
        name: 'Quick In',
        url: getBaseUrl(),
        publisher: { '@id': `${getBaseUrl()}/#organization` },
      },
    ],
  }
}

/**
 * The region tree. THROWS when the backend is down, unlike backendFetchPublic: an
 * area page that fell back to an empty tree would answer 404, and Google drops a
 * page for a 404 but retries a 500.
 */
export async function fetchDestinations(): Promise<RegionNode[]> {
  const res = await fetch(`${BACKEND_URL}/api/local/destinations`, { next: { revalidate: 300 } })
  if (!res.ok) throw new Error(`Backend ${res.status} for destinations`)
  return (await res.json()) as RegionNode[]
}
