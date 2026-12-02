// The nightly figure a listing CARD shows ("From X / night").
//
// The backend's search and wishlist reads carry `from_price`: the lowest guest
// nightly price over the searched stay or the next 12 months, available nights
// first (backend: from-price-core.ts). A read without it (an older backend, a
// single-listing read) falls back to the base `price_per_night`, which was the
// card's figure before.
export function cardPrice(listing: { from_price?: number | null; price_per_night: number }): number {
  const from = Number(listing.from_price)
  return Number.isFinite(from) && from > 0 ? from : listing.price_per_night
}
