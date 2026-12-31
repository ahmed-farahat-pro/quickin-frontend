// Unit tests for src/lib/seo-core.ts. Offline. Run with `npm test`.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createTranslator } from 'next-intl'
import { locales } from '../../src/i18n/config.ts'
import {
  areaPath, breadcrumbJsonLd, findArea, indexableAreas, jsonLdString, localizedAlternates,
  placeLabel, priceRange, SEO_LOCALES, vacationRentalJsonLd,
} from '../../src/lib/seo-core.ts'

const area = (slug, count, name_ar = null) => ({ id: slug, slug, name: slug, name_ar, count })
const REGIONS = [
  { ...area('north-coast', 24, 'الساحل الشمالي'), sub_areas: [area('maraqia', 6), area('lotus', 1), area('other', 9)] },
  { ...area('dahab', 0), sub_areas: [] },
  { ...area('typed-by-host', 7), sub_areas: [], custom: true },
]

test('the locale list matches the app', () => {
  assert.deepEqual([...SEO_LOCALES], [...locales])
})

describe('canonical and hreflang', () => {
  test('each language is its own canonical and names all the others', () => {
    const a = localizedAlternates('/explore', 'ar')
    assert.equal(a.canonical, '/ar/explore')
    assert.deepEqual(a.languages, {
      en: '/en/explore', ar: '/ar/explore', fr: '/fr/explore', es: '/es/explore', 'x-default': '/en/explore',
    })
  })
  test('a language the page is not written in points at English', () => {
    assert.equal(localizedAlternates('/terms', 'fr', ['en', 'ar']).canonical, '/en/terms')
    assert.deepEqual(localizedAlternates('/about', 'ar', ['en']), { canonical: '/en/about' })
  })
})

describe('area pages', () => {
  test('only places with enough stays are indexed; never "other" or a typed area', () => {
    assert.deepEqual(indexableAreas(REGIONS).map((a) => a.path), ['/stays/north-coast', '/stays/north-coast/maraqia'])
  })
  test('a thin place still resolves, an unknown one does not', () => {
    assert.equal(findArea(REGIONS, 'north-coast', 'lotus').count, 1)
    assert.equal(findArea(REGIONS, 'north-coast', 'nope'), null)
    assert.equal(findArea(REGIONS, 'north-coast', 'other'), null)
    assert.equal(findArea(REGIONS, 'typed-by-host'), null)
  })
  test('paths and names', () => {
    assert.equal(areaPath('ain-sokhna', 'porto-sokhna'), '/stays/ain-sokhna/porto-sokhna')
    assert.equal(placeLabel(REGIONS[0], 'ar'), 'الساحل الشمالي')
    assert.equal(placeLabel(REGIONS[1], 'ar'), 'dahab')
  })
  test('no price range across mixed currencies', () => {
    assert.deepEqual(priceRange([{ price: 900, currency: 'EGP' }, { price: 300, currency: 'EGP' }]), { min: 300, max: 900, currency: 'EGP' })
    assert.equal(priceRange([{ price: 900, currency: 'EGP' }, { price: 30, currency: 'USD' }]), null)
    assert.equal(priceRange([]), null)
  })
})

describe('structured data', () => {
  const rental = {
    id: 'x', url: 'https://e.com/x', title: 'Chalet', description: 'Nice', country: 'Egypt', region: 'North Coast',
    locality: 'Maraqia', approx: { lat: 30.84, lng: 28.93 }, images: ['https://e.com/1.jpg'], maxGuests: 4,
    bedrooms: 2, beds: 3, bathrooms: 1, isRoom: false, checkIn: '14:00', checkOut: '12:00',
    amenities: ['Pool', 'Air conditioning', 'Something else'], rating: 0, reviewCount: 0,
  }
  test('host text cannot close the script tag', () => {
    const out = jsonLdString({ name: '</script><script>alert(1)</script>' })
    assert.ok(!out.includes('<'))
    assert.equal(JSON.parse(out).name, '</script><script>alert(1)</script>')
  })
  test('carries what Google requires, and only amenities it knows', () => {
    const d = vacationRentalJsonLd(rental)
    assert.equal(d.containsPlace.occupancy.value, 4)
    assert.equal(d.address.addressCountry, 'EG')
    assert.equal(d.address.streetAddress, undefined)
    assert.deepEqual(d.containsPlace.amenityFeature.map((a) => a.name), ['pool', 'ac'])
  })
  test('no rating without reviews', () => {
    assert.equal(vacationRentalJsonLd(rental).aggregateRating, undefined)
    assert.equal(vacationRentalJsonLd({ ...rental, rating: 4.5, reviewCount: 2 }).aggregateRating.reviewCount, 2)
  })
  test('nothing rather than invalid markup', () => {
    assert.equal(vacationRentalJsonLd({ ...rental, approx: null }), null)
    assert.equal(vacationRentalJsonLd({ ...rental, images: [] }), null)
    assert.equal(vacationRentalJsonLd({ ...rental, maxGuests: null }), null)
  })
  test('breadcrumbs are numbered from 1', () => {
    assert.deepEqual(breadcrumbJsonLd([{ name: 'A', url: 'u' }]).itemListElement[0], {
      '@type': 'ListItem', position: 1, name: 'A', item: 'u',
    })
  })
})

describe('copy', () => {
  const load = (l) => JSON.parse(readFileSync(new URL(`../../src/messages/${l}.json`, import.meta.url), 'utf8'))
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]))
  const values = { place: 'P', region: 'R', area: 'A', price: '1', min: '1', max: '2', title: 'T', type: 'Y' }

  for (const locale of locales) {
    test(`${locale}: area copy is complete and formats for every count`, () => {
      const messages = load(locale)
      assert.deepEqual(keys(messages.areaPage).sort(), keys(load('en').areaPage).sort())
      const fail = (e) => { throw e }
      const area = createTranslator({ locale, messages, namespace: 'areaPage', onError: fail })
      const listing = createTranslator({ locale, messages, namespace: 'listingPage.meta', onError: fail })
      for (const count of [0, 1, 2, 5, 24]) {
        for (const key of keys(messages.areaPage)) assert.ok(!/[{}]/.test(area(key, { ...values, count })))
        const title = listing('seoTitle', { ...values, beds: count })
        assert.ok(title.includes('T') && title.includes('Y') && title.includes('P') && !/[{}]/.test(title), title)
      }
    })
  }
})
