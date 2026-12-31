// SEO snapshot of the live site. Read-only: it only GETs public pages.
//   node scripts/seo-snapshot.mjs [outfile.json]
// Run it before and after an SEO change and compare the two files.
import { writeFileSync } from 'node:fs'

const BASE = process.env.SEO_BASE || 'https://www.quickin-eg.com'
const UA = 'Mozilla/5.0 (compatible; seo-snapshot)'
const LOCALES = ['en', 'ar']
const STATIC = ['/explore', '/about', '/contact', '/links', '/signup', '/terms', '/privacy']

const get = (url, opts = {}) =>
  fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000), ...opts })

async function pool(items, size, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]) }
  }))
  return out
}

const attr = (tag, name) => tag?.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'))?.[1] ?? null
const count = (list, test) => list.filter(test).length
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? null }

async function status(url) {
  try { const r = await get(url, { redirect: 'manual' }); await r.body?.cancel(); return r.status }
  catch { return 0 }
}

async function page(url) {
  const start = performance.now()
  try {
    const res = await get(url, { redirect: 'manual' })
    const ttfb = Math.round(performance.now() - start)
    const html = await res.text()
    const tags = html.match(/<(?:meta|link)\b[^>]*>/gi) ?? []
    const meta = (n) => attr(tags.find((t) => attr(t, 'name') === n), 'content')
    const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
    const imgs = body.match(/<img\b[^>]*>/gi) ?? []
    return {
      url, status: res.status, ttfb,
      title: html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? null,
      description: meta('description'),
      noindex: tags.some((t) => attr(t, 'name') === 'robots' && /noindex/i.test(t)),
      canonical: attr(tags.find((t) => attr(t, 'rel') === 'canonical'), 'href'),
      hreflang: tags.filter((t) => /hreflang=/i.test(t)).length,
      jsonLd: (html.match(/<script[^>]*application\/ld\+json/gi) ?? []).length,
      h1: (body.match(/<h1\b/gi) ?? []).length,
      images: imgs.length,
      optimizedImages: count(imgs, (i) => i.includes('/_next/image')),
    }
  } catch (e) { return { url, status: 0, error: String(e) } }
}

const xml = await (await get(`${BASE}/sitemap.xml`)).text()
const sitemap = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
const listingIds = [...new Set(sitemap.map((u) => u.match(/\/explore\/([0-9a-f-]{36})$/)?.[1]).filter(Boolean))]
const sitemapStatus = await pool(sitemap, 6, status)

const targets = LOCALES.flatMap((l) => [
  ...STATIC.map((p) => ({ type: 'static', url: `${BASE}/${l}${p}` })),
  ...listingIds.map((id) => ({ type: 'listing', url: `${BASE}/${l}/explore/${id}` })),
])
const pages = await pool(targets, 6, async (t) => ({ type: t.type, ...(await page(t.url)) }))
const ok = pages.filter((p) => p.status === 200)
const canonicals = [...new Set(ok.map((p) => p.canonical).filter(Boolean))]
const canonicalStatus = Object.fromEntries(
  (await pool(canonicals, 6, async (u) => [u, await status(u)])))

// Added after the 2026-12-31 baseline, so counted apart to keep the rest comparable.
const areaPages = await pool(sitemap.filter((u) => /\/(en|ar)\/stays\//.test(u)), 6, page)

const listings = await (await get(`${BASE}/api/local/listings`)).json()
const photos = [...new Set(listings.flatMap((l) => (l.listing_images ?? []).map((i) => i.url)))]
const sizes = (await pool(photos, 8, async (u) => {
  try { return Number((await get(u, { method: 'HEAD' })).headers.get('content-length')) || null }
  catch { return null }
})).filter(Boolean)
const titles = listings.map((l) => l.title.trim())
const descs = listings.map((l) => (l.description ?? '').trim().length)

const summary = {
  sitemapUrls: sitemap.length,
  sitemapUrlsRedirecting: count(sitemapStatus, (s) => s >= 300 && s < 400),
  sitemapUrlsOk: count(sitemapStatus, (s) => s === 200),
  pagesChecked: pages.length,
  pagesOk: ok.length,
  pagesNoindex: count(ok, (p) => p.noindex),
  canonicalMissing: count(ok, (p) => !p.canonical),
  canonicalRedirecting: count(ok, (p) => canonicalStatus[p.canonical] >= 300 && canonicalStatus[p.canonical] < 400),
  canonicalSelf: count(ok, (p) => p.canonical === p.url),
  pagesWithHreflang: count(ok, (p) => p.hreflang > 0),
  pagesWithJsonLd: count(ok, (p) => p.jsonLd > 0),
  pagesWithoutOneH1: count(ok, (p) => p.h1 !== 1),
  imagesInHtml: ok.reduce((n, p) => n + p.images, 0),
  imagesOptimized: ok.reduce((n, p) => n + p.optimizedImages, 0),
  ttfbMedianMs: median(ok.map((p) => p.ttfb)),
  areaPages: areaPages.length,
  areaPagesOk: count(areaPages, (p) => p.status === 200 && !p.noindex && p.canonical === p.url),
  listings: listings.length,
  listingsSharingATitle: count(titles, (t) => titles.filter((x) => x === t).length > 1),
  listingsDescriptionUnder100Chars: count(descs, (n) => n < 100),
  listingsDescriptionMedianChars: median(descs),
  listingsWithReviews: count(listings, (l) => l.review_count > 0),
  listingsUnder8Photos: count(listings, (l) => (l.listing_images ?? []).length < 8),
  photos: photos.length,
  photosMeasured: sizes.length,
  photosTotalMB: +(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(1),
  photosMedianKB: Math.round((median(sizes) ?? 0) / 1000),
}
const out = process.argv[2]
if (out) writeFileSync(out, JSON.stringify({ takenAt: new Date().toISOString(), base: BASE, summary, pages: [...pages, ...areaPages] }, null, 2) + '\n')
console.log(JSON.stringify(summary, null, 2))
