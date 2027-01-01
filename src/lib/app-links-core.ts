// Rules for links that open the Quick In apps. Pure: no Next, no DOM, so
// test/unit/app-links-core.test.mjs loads it directly.
//
// Two jobs:
//   1. The bodies of the two files Apple and Google fetch before they let a web link
//      open an app (/.well-known/apple-app-site-association and assetlinks.json).
//   2. What /l/<listing id>, the link used in ads and by influencers, does on each device.

export const IOS_BUNDLE_ID = 'com.quickin.ahmed'
export const ANDROID_PACKAGE = 'com.quickin.app'
/** The team the App Store and TestFlight builds are signed under (see the mobile Fastfile). */
export const APPLE_TEAM_ID = '97DNR5Y3Y5'
/** Registered by both apps. Works without the verification files. */
export const APP_SCHEME = 'quickin'

/**
 * Paths iOS hands to the app. `??` is a locale prefix: the site redirects /explore/<id>
 * to /en/explore/<id>, so that is what people copy from the address bar.
 * Keep in step with AppLinks (iOS) and the App Links intent-filter (Android).
 */
export const APP_PATHS = ['/l/*', '/??/l/*', '/explore/*', '/??/explore/*', '/reservation/*']

export function appleAppSiteAssociation() {
  return {
    applinks: {
      details: [
        {
          appIDs: [`${APPLE_TEAM_ID}.${IOS_BUNDLE_ID}`],
          components: APP_PATHS.map((path) => ({ '/': path })),
        },
      ],
    },
  }
}

const SHA256_FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/

/** Comma-separated SHA-256 fingerprints, normalised; anything malformed is dropped. */
export function parseFingerprints(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => SHA256_FINGERPRINT.test(s))
}

/** Empty until a fingerprint is configured: a made-up one could never verify. */
export function assetLinks(fingerprints: string[]) {
  if (fingerprints.length === 0) return []
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]
}

export type Platform = 'ios' | 'android' | 'desktop'

export function detectPlatform(userAgent: string, maxTouchPoints = 0): Platform {
  if (/android/i.test(userAgent)) return 'android'
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios'
  // iPadOS reports itself as a Mac; no Mac has a touch screen.
  if (/macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios'
  return 'desktop'
}

/** A browser embedded in another app (Instagram, Facebook, TikTok…) on iOS. */
export function isIosInAppBrowser(userAgent: string): boolean {
  return (
    !/safari\//i.test(userAgent) ||
    /FBAN|FBAV|Instagram|musical_ly|TikTok|Bytedance|Snapchat/i.test(userAgent)
  )
}

export interface StoreLinks {
  ios: string | null
  android: string | null
}

export function storeUrl(platform: Platform, stores: StoreLinks): string | null {
  return platform === 'desktop' ? null : stores[platform]
}

/** The URL that opens a listing in the installed app. */
export function appUrl(platform: Platform, listingId: string, stores: StoreLinks): string {
  const target = `explore/${encodeURIComponent(listingId)}`
  if (platform !== 'android') return `${APP_SCHEME}://${target}`
  // Android browsers resolve an intent: URL themselves and go to the fallback when the
  // app is missing, where a bare custom scheme would show an error.
  const fallback = stores.android
    ? `S.browser_fallback_url=${encodeURIComponent(stores.android)};`
    : ''
  return `intent://${target}#Intent;scheme=${APP_SCHEME};package=${ANDROID_PACKAGE};${fallback}end`
}

export interface OpenPlan {
  /** Where to go first. */
  first: string
  /** Where to go if `first` did not leave the page; null when `first` always does. */
  fallback: string | null
}

/** What an ad link does the moment it loads. */
export function openPlan(input: {
  userAgent: string
  maxTouchPoints?: number
  listingId: string
  stores: StoreLinks
  /** The listing on the website, for computers and for a store we have no link to. */
  webUrl: string
}): OpenPlan {
  const platform = detectPlatform(input.userAgent, input.maxTouchPoints)
  const store = storeUrl(platform, input.stores)
  if (platform === 'desktop' || !store) return { first: input.webUrl, fallback: null }
  // Safari only shows this page when the universal link did not open the app, and a
  // custom scheme nobody handles pops an "address is invalid" alert there. Browsers
  // inside other apps skip universal links and stay silent, so they try the app first.
  if (platform === 'ios' && !isIosInAppBrowser(input.userAgent)) {
    return { first: store, fallback: null }
  }
  return { first: appUrl(platform, input.listingId, input.stores), fallback: store }
}
