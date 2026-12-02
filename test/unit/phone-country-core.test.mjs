// Unit tests for src/lib/local/phone-country-core.ts — the country picker in
// front of the phone field on sign-up (Guest and Host), Google "Complete your
// account" and the host application.
//
// The picker must never change what gets stored: whatever it hands the form has
// to normalize, through phone-core, to the same value a fully typed number would.
//
// Offline: no database, no network, no server. Run with `npm test`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_COUNTRY,
  DIAL_COUNTRIES,
  countryByIso,
  flagEmoji,
  joinPhone,
  matchDialPrefix,
  searchCountries,
  splitPhone,
} from '../../src/lib/local/phone-country-core.ts'
import { normalizePhone } from '../../src/lib/local/phone-core.ts'

describe('the country list', () => {
  test('covers the world, once per country', () => {
    assert.ok(DIAL_COUNTRIES.length >= 230, `only ${DIAL_COUNTRIES.length} countries`)
    const isos = DIAL_COUNTRIES.map((c) => c.iso)
    assert.equal(new Set(isos).size, isos.length, 'duplicate ISO code')
    for (const c of DIAL_COUNTRIES) {
      assert.match(c.iso, /^[A-Z]{2}$/)
      assert.match(c.dial, /^[1-9]\d{0,3}$/)
    }
  })

  test('Egypt is the default and is +20', () => {
    assert.equal(DEFAULT_COUNTRY, 'EG')
    assert.equal(countryByIso('eg')?.dial, '20')
  })

  test('the neighbours a host is most likely to be from', () => {
    const want = { SA: '966', AE: '971', KW: '965', QA: '974', JO: '962', LB: '961', MA: '212', GB: '44', US: '1', FR: '33' }
    for (const [iso, dial] of Object.entries(want)) assert.equal(countryByIso(iso)?.dial, dial, iso)
  })

  test('flag emoji', () => {
    assert.equal(flagEmoji('EG'), '🇪🇬')
    assert.equal(flagEmoji('gb'), '🇬🇧')
  })
})

describe('joinPhone — what the form submits', () => {
  test('an Egyptian mobile stores exactly as before, with or without the trunk 0', () => {
    for (const national of ['1012345678', '01012345678', '10 1234 5678', '١٠١٢٣٤٥٦٧٨']) {
      const joined = joinPhone('EG', national)
      assert.equal(normalizePhone(joined), '01012345678', `${national} → ${joined}`)
    }
  })

  test('a number abroad keeps its country code', () => {
    assert.equal(joinPhone('SA', '0501234567'), '+966 501234567')
    assert.equal(normalizePhone(joinPhone('SA', '0501234567')), '+966501234567')
    assert.equal(normalizePhone(joinPhone('GB', '07700 900123')), '+447700900123')
  })

  test('Italy keeps its leading 0', () => {
    assert.equal(joinPhone('IT', '06 1234 5678'), '+39 0612345678')
  })

  test('an empty number is empty, so required still bites', () => {
    assert.equal(joinPhone('EG', ''), '')
    assert.equal(joinPhone('EG', '  - '), '')
  })
})

describe('splitPhone — reading a stored or pasted value back', () => {
  test('empty → default country', () => {
    assert.deepEqual(splitPhone(''), { iso: 'EG', national: '' })
    assert.deepEqual(splitPhone(null, 'SA'), { iso: 'SA', national: '' })
  })

  test('the local Egyptian form phone-core stores', () => {
    assert.deepEqual(splitPhone('01012345678'), { iso: 'EG', national: '01012345678' })
  })

  test('E.164 and 00-prefixed numbers find their country', () => {
    assert.deepEqual(splitPhone('+966501234567'), { iso: 'SA', national: '501234567' })
    assert.deepEqual(splitPhone('00971 50 123 4567'), { iso: 'AE', national: '501234567' })
    assert.deepEqual(splitPhone('+447700900123'), { iso: 'GB', national: '7700900123' })
  })

  test('shared codes: the selected country wins, otherwise the main one', () => {
    assert.equal(splitPhone('+14165550100').iso, 'US')
    assert.equal(splitPhone('+14165550100', 'CA').iso, 'CA')
    assert.equal(splitPhone('+12685551234').iso, 'AG') // NANP area code
  })

  test('round trip', () => {
    for (const v of ['+966501234567', '+447700900123', '+12025550100']) {
      const { iso, national } = splitPhone(v)
      assert.equal(normalizePhone(joinPhone(iso, national)), v)
    }
  })

  test('matchDialPrefix prefers the longest code', () => {
    assert.equal(matchDialPrefix('212612345678')?.country.iso, 'MA')
    assert.equal(matchDialPrefix('201012345678')?.country.iso, 'EG')
  })
})

describe('searchCountries', () => {
  const list = [
    { iso: 'EG', dial: '20', name: 'مصر', englishName: 'Egypt' },
    { iso: 'AE', dial: '971', name: 'الإمارات العربية المتحدة', englishName: 'United Arab Emirates' },
    { iso: 'GB', dial: '44', name: 'المملكة المتحدة', englishName: 'United Kingdom' },
    { iso: 'US', dial: '1', name: 'الولايات المتحدة', englishName: 'United States' },
    { iso: 'CI', dial: '225', name: 'ساحل العاج', englishName: "Côte d'Ivoire" },
    { iso: 'SA', dial: '966', name: 'المملكة العربية السعودية', englishName: 'Saudi Arabia' },
  ]
  const isos = (q) => searchCountries(list, q).map((c) => c.iso)

  test('empty query returns everything', () => assert.equal(isos('').length, list.length))
  test('by English name, case-insensitive', () => assert.deepEqual(isos('egy'), ['EG']))
  test('by localized name, ignoring hamza', () => assert.deepEqual(isos('الامارات'), ['AE']))
  test('accent-free', () => assert.deepEqual(isos('cote'), ['CI']))
  test('word starts', () => assert.deepEqual(isos('arab').sort(), ['AE', 'SA']))
  test('prefix matches rank first', () => assert.deepEqual(isos('united'), ['AE', 'GB', 'US']))
  test('by dialing code, with or without +', () => {
    assert.deepEqual(isos('+966'), ['SA'])
    assert.deepEqual(isos('97'), ['AE'])
  })
  test('by ISO code', () => assert.deepEqual(isos('gb')[0], 'GB'))
  test('no match → empty', () => assert.deepEqual(isos('zzzz'), []))
})
