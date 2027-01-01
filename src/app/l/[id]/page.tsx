// /l/<listing id> — the link for ads and influencers.
//
// Opens the listing in the app, sends a phone without the app to its store, and sends a
// computer to the listing page. /explore/<id> stays the ordinary web page, so browsing
// and booking on a phone's browser is unaffected. The device rules are in
// lib/app-links-core.ts; this page is what link previews read and what someone sees if
// their browser blocks the jump.
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import type { Locale } from '@/i18n/config'
import type { Listing } from '@/lib/types'
import type { StoreLinks } from '@/lib/app-links-core'
import { backendFetch, backendFetchOr } from '@/lib/backend'
import { localizePathname } from '@/lib/i18n/pathname'
import OpenListing from './open-listing'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ id: string }> }

/** The listing, or null when it is missing or not public. */
async function publicListing(id: string): Promise<Listing | null> {
  const listing = await backendFetch<Listing | null>(
    `/api/local/listings/${encodeURIComponent(id)}`,
    { allow404: true },
  )
  if (!listing) return null
  if (listing.approval_status && listing.approval_status !== 'approved') return null
  return listing
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const listing = await publicListing(id).catch(() => null)
  if (!listing) return { robots: { index: false } }

  const title = `${listing.title} | Quick In`
  const description = (
    listing.description?.trim() || [listing.location, listing.country].filter(Boolean).join(', ')
  ).slice(0, 200)
  const cover = listing.listing_images[0]?.url || '/logo.png'
  return {
    title: listing.title,
    description,
    alternates: { canonical: `/explore/${listing.id}` },
    robots: { index: false, follow: true },
    openGraph: {
      title,
      description,
      // This page, not the canonical one: Facebook sends taps to og:url.
      url: `/l/${listing.id}`,
      type: 'website',
      siteName: 'Quick In',
      images: [{ url: cover, alt: listing.title }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [cover] },
  }
}

export default async function ListingAdLinkPage({ params }: Props) {
  const { id } = await params
  const listing = await publicListing(id)
  if (!listing) notFound()

  const t = await getTranslations('openApp')
  const locale = (await getLocale()) as Locale
  const stores = await backendFetchOr<StoreLinks>('/api/local/app-links', { ios: null, android: null })
  const cover = listing.listing_images[0]?.url
  const place = [listing.location, listing.country].filter(Boolean).join(', ')

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-5 py-10">
      <div className="w-full max-w-sm overflow-hidden rounded-button border border-border bg-card text-center card-shadow">
        {cover ? (
          // Listing photos come from hosts next/image is not configured for.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="aspect-[4/3] w-full object-cover" />
        ) : null}
        <div className="p-6">
          <h1 className="text-[22px] font-bold leading-tight text-primary">
            <bdi>{listing.title}</bdi>
          </h1>
          {place ? (
            <p className="mt-2 text-[14px] text-muted-foreground">
              <bdi>{place}</bdi>
            </p>
          ) : null}
          <OpenListing
            listingId={listing.id}
            stores={{ ios: stores.ios, android: stores.android }}
            webPath={localizePathname(`/explore/${listing.id}`, locale)}
            labels={{ open: t('open'), getApp: t('getApp'), website: t('website') }}
          />
        </div>
      </div>
    </main>
  )
}
