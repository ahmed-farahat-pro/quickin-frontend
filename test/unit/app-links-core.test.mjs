// Unit tests for src/lib/app-links-core.ts: the app verification files and what an ad
// link (/l/<listing id>) does on each device. Offline. Run with `npm test`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  appleAppSiteAssociation,
  assetLinks,
  parseFingerprints,
  detectPlatform,
  appUrl,
  openPlan,
} from '../../src/lib/app-links-core.ts'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const UA = {
  safari: `${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`,
  chromeIos: `${IPHONE} CriOS/130.0 Mobile/15E148 Safari/604.1`,
  instagramIos: `${IPHONE} Mobile/22A3354 Instagram 350.0.0`,
  facebookIos: `${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]`,
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
}
const stores = {
  ios: 'https://apps.apple.com/us/app/quickin-app/id1',
  android: 'https://play.google.com/store/apps/details?id=com.quickin.app',
}
const plan = (userAgent, extra = {}) =>
  openPlan({ userAgent, listingId: 'L9', stores, webUrl: '/en/explore/L9', ...extra })

describe('verification files', () => {
  test('Apple file names the store team, the bundle and the ad path', () => {
    const [detail] = appleAppSiteAssociation().applinks.details
    assert.deepEqual(detail.appIDs, ['97DNR5Y3Y5.com.quickin.ahmed'])
    const paths = detail.components.map((c) => c['/'])
    assert.ok(paths.includes('/l/*') && paths.includes('/??/explore/*'))
  })

  // Read as text: pathname.ts imports through the @/ alias, which Node cannot resolve.
  test('the proxy must not add a locale to them', () => {
    const source = readFileSync(new URL('../../src/lib/i18n/pathname.ts', import.meta.url), 'utf8')
    assert.match(source, /UNLOCALIZED_PREFIXES = \[[^\]]*'\/\.well-known'/)
  })

  test('fingerprints are normalised and malformed ones dropped', () => {
    const good = Array(32).fill('ab').join(':')
    assert.deepEqual(parseFingerprints(` ${good} ,nonsense,`), [good.toUpperCase()])
    assert.deepEqual(parseFingerprints(undefined), [])
  })

  test('Android file is empty until a fingerprint is set', () => {
    assert.deepEqual(assetLinks([]), [])
    assert.equal(assetLinks(['AA'])[0].target.package_name, 'com.quickin.app')
  })
})

describe('detectPlatform', () => {
  test('phones, computers, and an iPad that calls itself a Mac', () => {
    assert.equal(detectPlatform(UA.safari), 'ios')
    assert.equal(detectPlatform(UA.android), 'android')
    assert.equal(detectPlatform(UA.windows), 'desktop')
    assert.equal(detectPlatform(UA.mac, 0), 'desktop')
    assert.equal(detectPlatform(UA.mac, 5), 'ios')
  })
})

describe('openPlan', () => {
  test('a computer goes to the website listing', () => {
    assert.deepEqual(plan(UA.windows), { first: '/en/explore/L9', fallback: null })
  })

  test('iPhone browsers go straight to the App Store', () => {
    assert.deepEqual(plan(UA.safari), { first: stores.ios, fallback: null })
    assert.deepEqual(plan(UA.chromeIos), { first: stores.ios, fallback: null })
  })

  test('Instagram and Facebook on iPhone try the app, then the App Store', () => {
    const expected = { first: 'quickin://explore/L9', fallback: stores.ios }
    assert.deepEqual(plan(UA.instagramIos), expected)
    assert.deepEqual(plan(UA.facebookIos), expected)
  })

  test('Android tries the app, then Google Play', () => {
    const p = plan(UA.android)
    assert.match(p.first, /^intent:\/\/explore\/L9#Intent;scheme=quickin;package=com\.quickin\.app;/)
    assert.ok(p.first.includes(`S.browser_fallback_url=${encodeURIComponent(stores.android)};end`))
    assert.equal(p.fallback, stores.android)
  })

  test('a store with no link falls back to the website', () => {
    const none = { stores: { ios: null, android: null } }
    assert.equal(plan(UA.safari, none).first, '/en/explore/L9')
    assert.equal(plan(UA.android, none).first, '/en/explore/L9')
  })

  test('a listing id cannot break out of the URL', () => {
    assert.ok(!appUrl('android', 'a#b;end', stores).includes('a#b;end'))
  })
})
