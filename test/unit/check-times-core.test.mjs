// Unit tests for src/lib/local/check-times-core.ts — listing check-in/check-out
// times: validation (mirrors quickin-backend) and locale display.
// Offline. Run with `npm test`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_CHECK_IN_TIME,
  DEFAULT_CHECK_OUT_TIME,
  normalizeCheckTime,
  formatCheckTime,
} from '../../src/lib/local/check-times-core.ts'

test('defaults are 14:00 / 12:00', () => {
  assert.equal(DEFAULT_CHECK_IN_TIME, '14:00')
  assert.equal(DEFAULT_CHECK_OUT_TIME, '12:00')
})

describe('normalizeCheckTime', () => {
  test('accepts and pads', () => {
    assert.equal(normalizeCheckTime('14:00'), '14:00')
    assert.equal(normalizeCheckTime('9:05'), '09:05')
    assert.equal(normalizeCheckTime('23:59:00'), '23:59')
    assert.equal(normalizeCheckTime('00:00'), '00:00')
  })
  test('refuses invalid', () => {
    for (const bad of ['24:00', '12:60', '', 'noon', '1200', '2:00 PM', null, undefined, 14]) {
      assert.equal(normalizeCheckTime(bad), null, String(bad))
    }
  })
})

describe('formatCheckTime', () => {
  test('12-hour in en-US', () => {
    assert.match(formatCheckTime('14:00', 'en-US', '14:00'), /^2:00\s?PM$/)
    assert.match(formatCheckTime('12:00', 'en-US', '12:00'), /^12:00\s?PM$/)
    assert.match(formatCheckTime('00:30', 'en-US', '14:00'), /^12:30\s?AM$/)
  })
  test('24-hour in fr-FR', () => {
    assert.equal(formatCheckTime('14:00', 'fr-FR', '14:00'), '14:00')
  })
  test('garbage falls back to the default for that side', () => {
    assert.match(formatCheckTime('nope', 'en-US', '12:00'), /^12:00\s?PM$/)
    assert.match(formatCheckTime(null, 'en-US', '14:00'), /^2:00\s?PM$/)
  })
})
