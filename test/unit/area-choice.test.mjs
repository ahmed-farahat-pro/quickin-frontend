// Unit tests for src/lib/area-choice.ts — the area dropdown's form rule.
// Offline; run with `npm test`.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { OTHER_AREA, effectiveArea, initialAreaChoice } from '../../src/lib/area-choice.ts'

const CURATED = ['North Coast', 'Ain Sokhna', 'Dahab']

describe('effectiveArea', () => {
  test('a curated choice is sent as-is', () => {
    assert.equal(effectiveArea('Dahab', 'ignored'), 'Dahab')
  })
  test('"Other" sends the typed text, trimmed', () => {
    assert.equal(effectiveArea(OTHER_AREA, '  Siwa  '), 'Siwa')
  })
  test('"Other" with nothing typed sends empty, never the sentinel', () => {
    assert.equal(effectiveArea(OTHER_AREA, '   '), '')
  })
  test('no choice sends empty', () => {
    assert.equal(effectiveArea('', 'Siwa'), '')
  })
})

describe('initialAreaChoice', () => {
  test('empty stored region → nothing chosen', () => {
    assert.deepEqual(initialAreaChoice(null, CURATED), { choice: '', typed: '' })
    assert.deepEqual(initialAreaChoice('', CURATED), { choice: '', typed: '' })
  })
  test('curated region → that choice', () => {
    assert.deepEqual(initialAreaChoice('North Coast', CURATED), { choice: 'North Coast', typed: '' })
  })
  test('typed region → "Other" with the text prefilled', () => {
    assert.deepEqual(initialAreaChoice('Siwa', CURATED), { choice: OTHER_AREA, typed: 'Siwa' })
  })
  test('the sentinel differs from the resort one', () => {
    assert.notEqual(OTHER_AREA, '__other__')
  })
})
