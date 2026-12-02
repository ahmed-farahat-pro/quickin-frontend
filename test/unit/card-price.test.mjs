// Unit tests for src/lib/card-price.ts — the figure a listing card prints as
// "From X / night". Offline. Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardPrice } from '../../src/lib/card-price.ts'

test('the lowest night wins over the base rate', () => {
  assert.equal(cardPrice({ price_per_night: 5500, from_price: 3300 }), 3300)
})

test('falls back to the base rate when the read has no from_price', () => {
  assert.equal(cardPrice({ price_per_night: 5500 }), 5500)
  assert.equal(cardPrice({ price_per_night: 5500, from_price: null }), 5500)
})

test('a junk or non-positive from_price is not a price', () => {
  assert.equal(cardPrice({ price_per_night: 5500, from_price: 0 }), 5500)
  assert.equal(cardPrice({ price_per_night: 5500, from_price: Number.NaN }), 5500)
})
