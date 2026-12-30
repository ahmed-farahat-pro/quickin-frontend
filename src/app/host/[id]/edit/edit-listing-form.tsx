'use client'

// Host edit form: pre-filled from the listing, PATCHes to /api/local/listings/:id
// (server enforces ownership). Deliberately mirrors host/new/new-listing-form.tsx
// field-for-field — same photo uploader, same currency/country selects, same
// property-type icon grid, same area + amenity catalogs, same place-search + map
// pin, same weekend-day pills — so hosts see one consistent listing form whether
// they're creating or editing. It also reuses the `hostPage.create.*` translations
// so both flows read alike.
//
// Two things are specific to editing:
//  1. It sends a PARTIAL patch — only the fields the host actually changed. That
//     keeps a listing holding a legacy value (say a property type the catalogs no
//     longer offer) editable, and keeps a text-only edit from re-uploading every
//     photo as base64.
//  2. Saving sends the listing BACK FOR REVIEW (approval_status='pending',
//     unpublished until an admin approves). That is a heavy, destructive-feeling
//     side effect, so the host is told before they save, has to confirm, and sees
//     the resulting "Under review" chip afterwards.
import { useEffect, useRef, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { GuestPriceHint } from '@/components/features/host/guest-price-hint'
import dynamic from 'next/dynamic'
import { PROPERTY_TYPES, MAX_WEB_LISTING_PHOTOS, iconForPropertyType, propertyTypeKey } from '@/lib/property-types'
import RoomBathroomPicker from '@/components/host/room-bathroom-picker'
import { checkRoomListing, isRoomPropertyType, isRoomBathroomTag, normalizeRoomAmenities } from '@/lib/local/listing-room-policy'
import { REGIONS, AMENITIES } from '@/lib/listing-options'
import { checkListingPin } from '@/lib/local/listing-geo-policy'
import {
  COUNTRIES,
  REVERSE_GEOCODE_DEBOUNCE_MS,
  countryCodeFor,
  placeShort,
  reverseGeocodeUrl,
  reverseLabel,
} from '@/lib/local/geo-label-core'
import type { PlaceHit } from '@/lib/local/geo-label-core'
import { checkListingEdit } from '@/lib/local/listing-completeness-policy'
import { OTHER_RESORT, isResortNameMissing } from '@/lib/resort-choice'
import { checkResortName, MIN_RESORT_NAME_LETTERS } from '@/lib/local/resort-core'
import { OTHER_AREA, effectiveArea, initialAreaChoice } from '@/lib/area-choice'
import { checkAreaName, MIN_AREA_NAME_LETTERS } from '@/lib/local/area-core'
import { fileToCompressedDataUrl } from '@/lib/image'
import { bodyBytes, planPhotoUpload } from '@/lib/listing-photo-upload'
import { DEFAULT_WEEKEND_DAYS } from '@/lib/geo'
import {
  DAYS_IN_WEEK,
  anyWeekendRate,
  checkMonthlyPrices,
  checkStayDiscount,
  checkWeekendPrice,
  toAsciiPrice,
  resolveWeekendSchedule,
  MAX_STAY_DISCOUNT,
  MONTHS_IN_YEAR,
} from '@/lib/local/listing-pricing-core'
import { SeasonalPricingFields, useMonthNames } from '@/components/features/host/seasonal-pricing-fields'
import { StayDiscountFields } from '@/components/features/host/stay-discount-fields'
import { CANCELLATION_POLICIES, toPolicy } from '@/lib/cancellation-policies'
import type { CancellationPolicy } from '@/lib/cancellation-policies'
import { DEFAULT_CHECK_IN_TIME, DEFAULT_CHECK_OUT_TIME, normalizeCheckTime } from '@/lib/local/check-times-core'
import {
  checkListingTitle,
  normalizeListingTitle,
  MIN_TITLE_LETTERS,
  MAX_TITLE_LENGTH,
} from '@/lib/local/listing-title-policy'
import {
  CAPACITY_FIELDS,
  MIN_CAPACITY,
  checkListingCapacity,
  maxListingCapacity,
  parseCapacity,
} from '@/lib/local/listing-capacity-policy'
import { OwnershipDocField } from '../../ownership-doc'
import { ListingStatusChip } from '../../listing-status-chip'
import type { HostListingStatus } from '../../host-tabs'
import type { Listing } from '@/lib/types'

const C = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  tan: '#EFE6D8',
  ink: '#2A2220',
  muted: '#6B6055',
}

// The pin picker is shared with the create form (client-only — Leaflet needs window).
const LocationPickerMap = dynamic(() => import('../../new/location-picker-map'), {
  ssr: false,
  loading: () => (
    <div style={{ height: 260, borderRadius: 14, background: C.tan, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 13 }}>…</div>
  ),
})

const label: React.CSSProperties = {
  display: 'block',
  fontSize: 13.5,
  fontWeight: 700,
  color: C.ink,
  marginBottom: 6,
}

// The mark next to every label the host cannot clear. Same component, same
// reason as the create form: a rule enforced on save and shown nowhere on the
// page is a rule the host meets as a rejection.
function Req() {
  return (
    <span aria-hidden="true" style={{ color: C.burgundy, marginInlineStart: 3, fontWeight: 800 }}>
      *
    </span>
  )
}

const input: React.CSSProperties = {
  width: '100%',
  fontFamily: 'inherit',
  fontSize: 14.5,
  padding: '11px 14px',
  border: `1px solid ${C.tan}`,
  borderRadius: 14,
  background: '#fff',
  color: C.ink,
  boxSizing: 'border-box',
}

const fieldWrap: React.CSSProperties = { marginBottom: 18 }

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

const CURRENCIES = ['EGP', 'USD', 'EUR', 'SAR', 'AED', 'GBP'] as const

const dropdownStyle: React.CSSProperties = {
  listStyle: 'none',
  margin: '4px 0 0',
  padding: 4,
  position: 'absolute',
  top: '100%',
  left: 0,
  right: 0,
  zIndex: 50,
  background: '#fff',
  border: `1px solid ${C.tan}`,
  borderRadius: 12,
  boxShadow: '0 12px 30px rgba(42,34,32,0.14)',
  maxHeight: 260,
  overflowY: 'auto',
}

/** Legacy rows have no approval_status — treat anything unknown as published
 *  (same rule as the host dashboard's listingStatus). */
function statusOf(approval: string | null | undefined): HostListingStatus {
  return approval === 'pending' || approval === 'rejected' ? approval : 'approved'
}

/** Same members, ignoring order — amenities are a set, not a sequence. */
function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const norm = (list: readonly string[]) => [...list].map((s) => s.toLowerCase()).sort()
  const [x, y] = [norm(a), norm(b)]
  return x.every((v, i) => v === y[i])
}

/** The stored month → rate map, cleaned to exactly what the form can produce:
 *  months 1..12 with a positive whole rate. Both the seed and the
 *  did-this-change comparison go through here, so a listing carrying a junk or
 *  out-of-range month doesn't read as an edit the moment the form loads. */
function storedMonthlyPrices(stored: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [month, price] of Object.entries(stored ?? {})) {
    const m = Number(month)
    if (!Number.isInteger(m) || m < 1 || m > MONTHS_IN_YEAR) continue
    if (Number.isFinite(price) && price > 0) out[String(m)] = Math.round(price)
  }
  return out
}

/** The same map as the text the twelve fields hold. Months with no rate stay
 *  absent, which is what "this month uses the price per night" looks like. */
function seedMonthlyPrices(stored: Record<string, number> | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [month, price] of Object.entries(storedMonthlyPrices(stored))) {
    out[month] = String(price)
  }
  return out
}

/** A stored discount as field text. `0` is the resting value of a `NOT NULL
 *  DEFAULT 0` column and means "no discount", so it shows as an empty field
 *  rather than a literal 0 the host would have to clear. */
function seedDiscount(stored: number | undefined): string {
  return Number.isFinite(stored) && (stored ?? 0) > 0 ? String(Math.round(stored as number)) : ''
}

/** The month → rate maps compared as VALUES, so a re-render that rebuilds the
 *  object doesn't read as an edit. */
function sameMonthlyPrices(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => a[k] === b[k])
}

export type ResortOption = { id: string; name: string; region: string }

export function EditListingForm({
  listing,
  hasOwnershipDoc,
  resorts = [],
  commissionRate = 0,
}: {
  listing: Listing
  /** A proof-of-ownership document is already stored for this listing. Its bytes
   *  stay admin-only, so the host only ever sees this flag. */
  hasOwnershipDoc: boolean
  resorts?: ResortOption[]
  /** Platform commission as a fraction — drives the "guests will see" hint. */
  commissionRate?: number
}) {
  const router = useRouter()
  const t = useTranslations('hostPage.create')
  const tEdit = useTranslations('hostPage.edit')
  // The chips the host already knows from their listings screen.
  const tDash = useTranslations('hostPage.dashboard')
  // Month names for the seasonal fields, and for naming the offending month
  // when one of them is refused on save.
  const monthNames = useMonthNames()

  const [title, setTitle] = useState(listing.title ?? '')
  const [description, setDescription] = useState(listing.description ?? '')
  const [location, setLocation] = useState(listing.location ?? '')
  const [country, setCountry] = useState(listing.country?.trim() || 'Egypt')
  // A stored region outside the curated list is a typed area: start on "Other"
  // with the (possibly server-canonicalized) name in the box. See area-choice.ts.
  const [region, setRegion] = useState(
    () => initialAreaChoice(listing.region, REGIONS.map((r) => r.value)).choice
  )
  const [regionOther, setRegionOther] = useState(
    () => initialAreaChoice(listing.region, REGIONS.map((r) => r.value)).typed
  )
  const areaTyped = region === OTHER_AREA
  const areaValue = effectiveArea(region, regionOther)
  // Resort: seed from whichever column the listing uses. A catalog listing starts on
  // its resort id; a free-text one starts on "Other" with the typed name showing, so
  // the host sees what guests see rather than an empty box.
  const [resortId, setResortId] = useState(
    listing.resort_id ? String(listing.resort_id) : listing.resort ? OTHER_RESORT : ''
  )
  const [resortOther, setResortOther] = useState(listing.resort_id ? '' : (listing.resort ?? ''))

  const [lat, setLat] = useState<number | null>(listing.lat ?? null)
  const [lng, setLng] = useState<number | null>(listing.lng ?? null)
  // 'locating'/'fail' belong to the forward geocode (words → pin); 'naming'/
  // 'nameFail' to the reverse one (pin → words). One state because they share
  // the single hint line under the map and can never run at the same time.
  const [geo, setGeo] = useState<'idle' | 'locating' | 'fail' | 'naming' | 'nameFail'>('idle')
  const [placeResults, setPlaceResults] = useState<PlaceHit[]>([])
  const [placeOpen, setPlaceOpen] = useState(false)
  const placeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const placeAbortRef = useRef<AbortController | null>(null)
  const placeBlurRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The reverse geocode gets its own debounce + abort so a pin drag and a
  // half-typed location in the field never cancel one another.
  const reverseDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reverseAbortRef = useRef<AbortController | null>(null)
  const [price, setPrice] = useState(listing.price_per_night != null ? String(listing.price_per_night) : '')
  const [weekendPrice, setWeekendPrice] = useState(listing.weekend_price != null ? String(listing.weekend_price) : '')
  // Seeded from the listing, falling back to moderate — the database default, so a
  // listing written before the column existed shows what the backend would apply.
  const [cancellationPolicy, setCancellationPolicy] = useState<CancellationPolicy>(
    toPolicy(listing.cancellation_policy)
  )
  // Seeded from the listing; a payload without them gets the backend defaults.
  const startCheckIn = normalizeCheckTime(listing.check_in_time) ?? DEFAULT_CHECK_IN_TIME
  const startCheckOut = normalizeCheckTime(listing.check_out_time) ?? DEFAULT_CHECK_OUT_TIME
  const [checkInTime, setCheckInTime] = useState(startCheckIn)
  const [checkOutTime, setCheckOutTime] = useState(startCheckOut)
  const [weekendDays, setWeekendDays] = useState<number[]>(listing.weekend_days ?? DEFAULT_WEEKEND_DAYS)
  // Seasonal per-month rates and the two length-of-stay discounts, seeded from
  // the listing. Held as the raw text the host types (see the create form) —
  // `''` is a cleared month / no discount, which is exactly what the API stores
  // as an absent key and a 0.
  const [monthlyPrices, setMonthlyPrices] = useState<Record<string, string>>(() =>
    seedMonthlyPrices(listing.monthly_prices)
  )
  // The weekend rate per month, beating the flat weekendPrice in its month.
  const [monthlyWeekendPrices, setMonthlyWeekendPrices] = useState<Record<string, string>>(() =>
    seedMonthlyPrices(listing.monthly_weekend_prices)
  )
  const [weeklyDiscount, setWeeklyDiscount] = useState(seedDiscount(listing.weekly_discount))
  const [monthlyDiscount, setMonthlyDiscount] = useState(seedDiscount(listing.monthly_discount))
  const [currency, setCurrency] = useState(listing.currency?.trim() || 'EGP')
  const [bedrooms, setBedrooms] = useState(String(listing.bedrooms ?? 1))
  const [beds, setBeds] = useState(String(listing.beds ?? 1))
  const [bathrooms, setBathrooms] = useState(String(listing.bathrooms ?? 1))
  const [maxGuests, setMaxGuests] = useState(String(listing.max_guests ?? 2))
  const [propertyType, setPropertyType] = useState(listing.property_type ?? 'Apartment')
  const [amenities, setAmenities] = useState<string[]>(listing.amenities ?? [])
  // Existing photos come back ordered; index 0 is the cover. New device uploads
  // are appended as compressed base64 data URLs — the API accepts both forms.
  const initialPhotos = useMemo<string[]>(
    () =>
      [...(listing.listing_images ?? [])]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((img) => img.url)
        .filter(Boolean),
    [listing.listing_images]
  )
  const [photos, setPhotos] = useState<string[]>(initialPhotos)
  // Existing web uploads are stored as base64 data URLs, so re-sending an
  // unchanged set on a text-only edit can push the PATCH past the ~4.5MB body
  // limit and fail the save. Only send `images` when the set actually changed
  // (updateListing leaves photos untouched when the key is omitted).
  const photosDirty =
    photos.length !== initialPhotos.length ||
    photos.some((url, i) => url !== initialPhotos[i])
  const [photoBusy, setPhotoBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  // A freshly-picked ownership document. Only sent when the host actually
  // replaces it, because submitting one re-queues the listing for review.
  const [ownershipDoc, setOwnershipDoc] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Two-step save: the host confirms the listing goes back for review.
  const [confirming, setConfirming] = useState(false)
  // The approval status the API returned after a successful save ('pending').
  const [savedStatus, setSavedStatus] = useState<HostListingStatus | null>(null)

  const currentStatus = statusOf(listing.approval_status)
  const statusLabel: Record<HostListingStatus, string> = {
    approved: tDash('filters.published'),
    pending: tDash('badge.pending'),
    rejected: tDash('badge.rejected'),
    // The editor derives its chip from approval_status alone, so it never shows
    // these two — the visibility states belong to the dashboard card, where the
    // button that changes them lives. Present so the label map stays total and a
    // future use cannot ship without wording.
    deactivated: tDash('badge.deactivated'),
    blocked: tDash('badge.blocked'),
  }

  // Older listings may hold a value the standardised lists don't cover (the
  // currency used to be a free-text box). Surface it as an extra option so
  // switching to a <select> never silently rewrites the host's data.
  const countryOptions = COUNTRIES.some((c) => c.name === country)
    ? COUNTRIES
    : [...COUNTRIES, { name: country, code: '' }]
  const currencyOptions: string[] = (CURRENCIES as readonly string[]).includes(currency)
    ? [...CURRENCIES]
    : [...CURRENCIES, currency]
  // Same idea for the property-type grid: a type this listing already holds but
  // the grid doesn't offer (e.g. one created on mobile) still shows as selected.
  const propertyOptions = PROPERTY_TYPES.some((p) => p.value === propertyType)
    ? PROPERTY_TYPES
    : [...PROPERTY_TYPES, { value: propertyType, key: '', Icon: iconForPropertyType(propertyType) }]
  // …and for amenities saved elsewhere that aren't in the web catalog.
  const amenityOptions = [
    ...AMENITIES,
    ...amenities
      // The room's bathroom tag has its own picker, so it is not an extra chip.
      .filter((a) => !AMENITIES.some((c) => c.value.toLowerCase() === a.toLowerCase()) && !isRoomBathroomTag(a))
      .map((a) => ({ value: a, key: '', Icon: null })),
  ]

  // A weekend is part of a week — the last unlit day stays unlit, same as on the
  // create form. A listing saved with all seven before this rule existed still
  // loads with all seven lit: nothing here turns pills off for the host, but the
  // note under them says what has to change before the form will save.
  // See lib/local/listing-pricing-core.ts.
  const weekendDaysFull = weekendDays.length >= DAYS_IN_WEEK - 1
  // …and the opposite end: every pill off under a rate the host typed. Unlike
  // the whole-week case the pills can reach this one freely, so the note under
  // them is the only warning before Save refuses.
  const typedWeekendRate = checkWeekendPrice(weekendPrice)
  const typedWeekendMonths = checkMonthlyPrices(monthlyWeekendPrices)
  const weekendDaysMissing =
    weekendDays.length === 0 &&
    anyWeekendRate(
      typedWeekendRate.ok ? typedWeekendRate.value : null,
      typedWeekendMonths.ok ? typedWeekendMonths.value : null
    ) !== null

  function toggleWeekendDay(day: number) {
    setWeekendDays((prev) => {
      if (prev.includes(day)) return prev.filter((d) => d !== day)
      if (prev.length >= DAYS_IN_WEEK - 1) return prev
      return [...prev, day].sort()
    })
  }

  // Emptying a month clears it, so the key is dropped rather than kept blank —
  // same as the create form.
  function setMonthPrice(month: string, value: string) {
    setMonthlyPrices((prev) => {
      const next = { ...prev }
      if (value.trim() === '') delete next[month]
      else next[month] = value
      return next
    })
  }

  function setMonthWeekendPrice(month: string, value: string) {
    setMonthlyWeekendPrices((prev) => {
      const next = { ...prev }
      if (value.trim() === '') delete next[month]
      else next[month] = value
      return next
    })
  }

  function toggleAmenity(value: string) {
    setAmenities((prev) =>
      prev.some((a) => a.toLowerCase() === value.toLowerCase())
        ? prev.filter((a) => a.toLowerCase() !== value.toLowerCase())
        : [...prev, value]
    )
  }

  // Forward-geocode the typed location (scoped to the chosen country) so the map
  // recenters + drops a pin there. The host can still tap/drag to fine-tune.
  async function geocodeLocation() {
    const q = location.trim()
    if (!q) return
    setGeo('locating')
    try {
      const code = countryCodeFor(country)
      const cc = code ? `&countrycodes=${code}` : ''
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1${cc}&q=${encodeURIComponent(q)}`
      )
      const data = await res.json()
      const hit = Array.isArray(data) ? data[0] : null
      if (hit?.lat && hit?.lon) {
        setLat(Number(hit.lat))
        setLng(Number(hit.lon))
        setGeo('idle')
      } else {
        setGeo('fail')
      }
    } catch {
      setGeo('fail')
    }
  }

  // Live place search (multiple results, scoped to the chosen country) so the
  // host can search a city/area and pick the right spot to pin — even when they
  // are physically somewhere else. Picking a result recenters the map + pins it.
  function runPlaceSearch(query: string) {
    placeAbortRef.current?.abort()
    const q = query.trim()
    if (q.length < 2) {
      setPlaceResults([])
      return
    }
    const controller = new AbortController()
    placeAbortRef.current = controller
    const code = countryCodeFor(country)
    const cc = code ? `&countrycodes=${code}` : ''
    fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6${cc}&q=${encodeURIComponent(q)}`,
      { signal: controller.signal },
    )
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (controller.signal.aborted) return
        const arr = (Array.isArray(data) ? data : []) as Array<{
          display_name?: string; name?: string; lat?: string; lon?: string; address?: Record<string, string>
        }>
        const hits: PlaceHit[] = arr
          .map((d) => ({ label: String(d.display_name || ''), short: placeShort(d), lat: Number(d.lat), lon: Number(d.lon) }))
          .filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lon) && !!h.label)
        setPlaceResults(hits)
      })
      .catch((err) => {
        if ((err as Error)?.name !== 'AbortError') setPlaceResults([])
      })
  }

  function onLocationChange(value: string) {
    setLocation(value)
    setGeo('idle')
    setPlaceOpen(true)
    if (placeDebounceRef.current) clearTimeout(placeDebounceRef.current)
    placeDebounceRef.current = setTimeout(() => runPlaceSearch(value), 300)
  }

  // The other direction: the host moved the pin, so the words have to follow.
  //
  // Coordinates are set at once — the pin must never lag the drag — and the
  // label is fetched after the pin settles. Whatever comes back REPLACES the
  // Location field: the field means "the words for where the pin is", and a
  // stale address next to a moved pin is the bug this exists to fix. A host who
  // wants their own wording types it after they finish moving the pin.
  //
  // The open autocomplete is closed and its results dropped, because they answer
  // a query the host has stopped caring about — the pin is the input now.
  function onPinChange(nextLat: number, nextLng: number) {
    setLat(nextLat)
    setLng(nextLng)
    setPlaceOpen(false)
    setPlaceResults([])
    if (placeDebounceRef.current) clearTimeout(placeDebounceRef.current)
    placeAbortRef.current?.abort()

    if (reverseDebounceRef.current) clearTimeout(reverseDebounceRef.current)
    reverseAbortRef.current?.abort()
    setGeo('naming')
    reverseDebounceRef.current = setTimeout(() => {
      const controller = new AbortController()
      reverseAbortRef.current = controller
      fetch(reverseGeocodeUrl(nextLat, nextLng), { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (controller.signal.aborted) return
          const label = reverseLabel(data)
          if (label) {
            setLocation(label)
            setGeo('idle')
          } else {
            // Nominatim knows the coordinate but has no words for it (open
            // desert, open sea). Leave the field alone and say so.
            setGeo('nameFail')
          }
        })
        .catch((err) => {
          if ((err as Error)?.name !== 'AbortError') setGeo('nameFail')
        })
    }, REVERSE_GEOCODE_DEBOUNCE_MS)
  }

  function pickPlace(h: PlaceHit) {
    setLocation(h.short || h.label)
    setLat(h.lat)
    setLng(h.lon)
    setGeo('idle')
    setPlaceResults([])
    setPlaceOpen(false)
  }

  // Clean up the debounce + in-flight search on unmount.
  useEffect(() => {
    return () => {
      if (placeDebounceRef.current) clearTimeout(placeDebounceRef.current)
      if (placeBlurRef.current) clearTimeout(placeBlurRef.current)
      if (reverseDebounceRef.current) clearTimeout(reverseDebounceRef.current)
      placeAbortRef.current?.abort()
      reverseAbortRef.current?.abort()
    }
  }, [])

  async function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = '' // allow re-picking the same file
    if (!files.length) return
    const room = MAX_WEB_LISTING_PHOTOS - photos.length
    if (room <= 0) {
      setError(t('errors.tooManyPhotos', { max: MAX_WEB_LISTING_PHOTOS }))
      return
    }
    setPhotoBusy(true)
    setError(null)
    try {
      const picked = files.slice(0, room)
      const encoded: string[] = []
      for (const f of picked) {
        try {
          encoded.push(await fileToCompressedDataUrl(f))
        } catch {
          setError(t('errors.photoFailed'))
        }
      }
      setPhotos((prev) => [...prev, ...encoded].slice(0, MAX_WEB_LISTING_PHOTOS))
      if (files.length > room) setError(t('errors.tooManyPhotos', { max: MAX_WEB_LISTING_PHOTOS }))
    } finally {
      setPhotoBusy(false)
    }
  }

  function removePhoto(i: number) {
    setPhotos((prev) => prev.filter((_, idx) => idx !== i))
  }

  /** Move a photo one slot earlier/later. Array order IS display order, so this
   *  is all "reorder" means — and moving to index 0 is what "set cover" does. */
  function movePhoto(from: number, to: number) {
    setPhotos((prev) => {
      if (to < 0 || to >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  /**
   * Only the fields the host actually changed. The API treats an absent key as
   * "leave it alone", so a partial patch is both smaller and safer: values this
   * listing already holds are never re-validated, and photos (base64 data URLs)
   * only travel when the set changed. Returns null when nothing differs.
   */
  function buildPatch(): Record<string, unknown> | null {
    const patch: Record<string, unknown> = {}
    const text = (v: string) => v.trim()
    // A capacity the host is midway through typing (blank, `0`, `2.5`) is not an
    // edit — buildPatch runs on every render, so it falls back to what the
    // listing already holds and lets onSubmit be the one that objects.
    const int = (v: string, current: number | null, d: number) => parseCapacity(v) ?? current ?? d

    if (text(title) !== (listing.title ?? '').trim()) patch.title = text(title)
    if (text(description) !== (listing.description ?? '').trim()) patch.description = text(description) || null
    if (text(location) !== (listing.location ?? '').trim()) patch.location = text(location) || null
    if (text(country) !== (listing.country ?? '').trim()) patch.country = text(country) || null
    if (text(areaValue) !== (listing.region ?? '').trim()) patch.region = text(areaValue) || null
    // Resort is one logical field; the server turns it into resort_id/resort_name/region.
    const startedAt = listing.resort_id ? String(listing.resort_id) : listing.resort ? OTHER_RESORT : ''
    const startedOther = listing.resort_id ? '' : (listing.resort ?? '')
    if (areaTyped) {
      // A typed area has no catalog: the resort is only the optional free text.
      const nameNow = text(resortOther)
      if (listing.resort_id || nameNow !== startedOther.trim()) {
        patch.resort_id = null
        patch.resort_name = nameNow || null
      }
    } else if (resortId !== startedAt || (resortId === OTHER_RESORT && text(resortOther) !== startedOther.trim())) {
      patch.resort_id = resortId && resortId !== OTHER_RESORT ? resortId : null
      patch.resort_name = resortId === OTHER_RESORT ? text(resortOther) || null : null
    }
    if ((lat ?? null) !== (listing.lat ?? null)) patch.lat = lat ?? null
    if ((lng ?? null) !== (listing.lng ?? null)) patch.lng = lng ?? null

    const priceNum = Number(price)
    if (priceNum !== Number(listing.price_per_night)) patch.price_per_night = priceNum
    // buildPatch also runs on every render (it is what `dirty` is), so it never
    // throws on a bad rate — onSubmit is the one that stops and says so.
    const wk = checkWeekendPrice(weekendPrice)
    const nextWeekendPrice = wk.ok ? wk.value : null
    const weekendPriceChanged = nextWeekendPrice !== (listing.weekend_price ?? null)
    if (weekendPriceChanged) patch.weekend_price = nextWeekendPrice
    if (cancellationPolicy !== toPolicy(listing.cancellation_policy)) {
      patch.cancellation_policy = cancellationPolicy
    }
    // Only a valid, changed time travels — onSubmit refuses an invalid one.
    const nextCheckIn = normalizeCheckTime(checkInTime)
    if (nextCheckIn && nextCheckIn !== startCheckIn) patch.check_in_time = nextCheckIn
    const nextCheckOut = normalizeCheckTime(checkOutTime)
    if (nextCheckOut && nextCheckOut !== startCheckOut) patch.check_out_time = nextCheckOut
    // Weekend days are only meaningful alongside a weekend rate, flat or for a month — they are
    // saved together, and cleared together.
    const storedWeekendMonths = storedMonthlyPrices(listing.monthly_weekend_prices)
    const weekendMonthsTyped = checkMonthlyPrices(monthlyWeekendPrices)
    const nextWeekendMonths = weekendMonthsTyped.ok ? weekendMonthsTyped.value : storedWeekendMonths
    if (!sameMonthlyPrices(nextWeekendMonths, storedWeekendMonths)) {
      patch.monthly_weekend_prices = nextWeekendMonths
    }
    const nextWeekendDays = anyWeekendRate(nextWeekendPrice, nextWeekendMonths) !== null ? weekendDays : null
    const currentWeekendDays = listing.weekend_days ?? null
    const daysChanged =
      (nextWeekendDays === null) !== (currentWeekendDays === null) ||
      (nextWeekendDays !== null &&
        currentWeekendDays !== null &&
        (nextWeekendDays.length !== currentWeekendDays.length ||
          nextWeekendDays.some((d, i) => d !== currentWeekendDays[i])))
    if (daysChanged) patch.weekend_days = nextWeekendDays
    // Seasonal months and the two length-of-stay discounts. Like the weekend
    // rate above, buildPatch never throws on a value the host is midway through
    // typing — it falls back to what the listing already holds, and onSubmit is
    // what stops and names the problem.
    const storedMonths = storedMonthlyPrices(listing.monthly_prices)
    const monthsCheck = checkMonthlyPrices(monthlyPrices)
    const nextMonths = monthsCheck.ok ? monthsCheck.value : storedMonths
    if (!sameMonthlyPrices(nextMonths, storedMonths)) patch.monthly_prices = nextMonths
    const weeklyCheck = checkStayDiscount(weeklyDiscount)
    const nextWeekly = weeklyCheck.ok ? weeklyCheck.value : (listing.weekly_discount ?? 0)
    if (nextWeekly !== (listing.weekly_discount ?? 0)) patch.weekly_discount = nextWeekly
    const monthlyCheck = checkStayDiscount(monthlyDiscount)
    const nextMonthly = monthlyCheck.ok ? monthlyCheck.value : (listing.monthly_discount ?? 0)
    if (nextMonthly !== (listing.monthly_discount ?? 0)) patch.monthly_discount = nextMonthly
    if (text(currency) !== (listing.currency ?? '').trim()) patch.currency = text(currency) || 'EGP'

    const nextBedrooms = int(bedrooms, listing.bedrooms, 1)
    const nextBeds = int(beds, listing.beds, 1)
    const nextBathrooms = int(bathrooms, listing.bathrooms, 1)
    const nextGuests = int(maxGuests, listing.max_guests, 2)
    if (nextBedrooms !== (listing.bedrooms ?? 1)) patch.bedrooms = nextBedrooms
    if (nextBeds !== (listing.beds ?? 1)) patch.beds = nextBeds
    if (nextBathrooms !== (listing.bathrooms ?? 1)) patch.bathrooms = nextBathrooms
    if (nextGuests !== (listing.max_guests ?? 2)) patch.max_guests = nextGuests
    if (propertyType !== (listing.property_type ?? '')) patch.property_type = propertyType || null
    // Normalized for the type being saved: a Room keeps its one bathroom tag,
    // any other type drops it (lib/local/listing-room-policy.ts).
    const nextAmenities = normalizeRoomAmenities(propertyType, amenities)
    if (!sameSet(nextAmenities, listing.amenities ?? [])) patch.amenities = nextAmenities

    // Full ordered set — the form owns photos, so this replaces them.
    if (photosDirty) patch.images = photos
    // Re-submitting proof of ownership sends the listing back for review.
    if (ownershipDoc) patch.ownership_doc = ownershipDoc

    return Object.keys(patch).length ? patch : null
  }

  const patch = buildPatch()
  // A weekend rate the host typed but that isn't a rate (0, a negative) is not a
  // change buildPatch can carry — it patches to null, which usually equals what
  // is already stored, and the form would sit there saying "No changes yet"
  // while the host waits for the 0 they typed to save. Counting it as dirty is
  // what lets them press Save and be told why it can't.
  const weekendCheck = checkWeekendPrice(weekendPrice)
  const weekendPriceOk = weekendCheck.ok
  // The same trick for the day set, which has two ways to be wrong: it can cover
  // the whole week (what a listing saved before that rule existed still holds)
  // or it can cover no day at all under a rate the host typed — a rate that
  // would store fine and then never be charged on a single night. Both are only
  // problems while there IS a rate: if the host is clearing it, the days are
  // being cleared with it, and refusing that save would trap them on a form they
  // are in the middle of fixing.
  const weekendMonthsCheck = checkMonthlyPrices(monthlyWeekendPrices)
  const weekendSchedule = resolveWeekendSchedule(
    anyWeekendRate(
      weekendCheck.ok ? weekendCheck.value : null,
      weekendMonthsCheck.ok ? weekendMonthsCheck.value : null
    ),
    weekendDays
  )
  // Same trick again for the seasonal months and the discounts: a value that
  // isn't valid patches to what is already stored, i.e. to nothing, so without
  // this the form would sit on "No changes yet" while the host waited for the 0
  // they typed into August to save.
  const monthsCheck = checkMonthlyPrices(monthlyPrices)
  const weeklyCheck = checkStayDiscount(weeklyDiscount)
  const monthlyCheck = checkStayDiscount(monthlyDiscount)
  const dirty =
    patch !== null ||
    !weekendPriceOk ||
    !weekendSchedule.ok ||
    !monthsCheck.ok ||
    !weekendMonthsCheck.ok ||
    !weeklyCheck.ok ||
    !monthlyCheck.ok

  // Same helper, same keys and same field labels as the create form — the two
  // doors must not describe the same rule in two different ways.
  function completenessMessage(problem: {
    code: 'required' | 'letters' | 'tooShort' | 'tooFew'
    field: 'description' | 'location' | 'region' | 'pin' | 'propertyType' | 'photos'
    min?: number
  }): string {
    if (problem.field === 'pin') return t('errors.pinRequired')
    return t(`errors.completeness.${problem.code}`, {
      field: t(`fields.${problem.field}`),
      min: problem.min ?? 0,
    })
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (busy || savedStatus) return

    // A title has to read as a title: `@@@@@` cleared the old non-empty check
    // and published as the listing's name. Same rule the API runs — see
    // lib/local/listing-title-policy.ts.
    const trimmedTitle = normalizeListingTitle(title)
    const titleProblem = checkListingTitle(trimmedTitle)
    if (titleProblem) {
      setError(t(`errors.title.${titleProblem.code}`, { min: MIN_TITLE_LETTERS, max: MAX_TITLE_LENGTH }))
      return
    }
    // The rules the create door holds, applied to the fields THIS save changes —
    // see lib/local/listing-completeness-policy.ts. A listing that cleared the
    // bar when it was created must not be editable back below it, and clearing a
    // field is changing it. Fields the host hasn't touched are left alone, so a
    // listing made before the rule existed can still have its price fixed
    // without being held hostage to a description it never had. Same check the
    // API runs, against the same stored values.
    const editProblem = checkListingEdit(patch ?? {}, {
      region: listing.region,
      resort_id: listing.resort_id,
      resort_name: listing.resort,
      lat: listing.lat,
      lng: listing.lng,
    })
    if (editProblem) {
      setError(completenessMessage(editProblem))
      return
    }
    // A typed ("Other") area must read as a place name — judged only when this
    // save changes it. Same rule the API runs — see lib/local/area-core.ts.
    const areaProblem = areaTyped && patch && 'region' in patch ? checkAreaName(regionOther) : null
    if (areaProblem) {
      setError(t(`errors.areaName.${areaProblem.code}`, { min: MIN_AREA_NAME_LETTERS }))
      return
    }
    const priceNum = Number(price)
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setError(t('errors.priceInvalid'))
      return
    }
    // Same rule as the create form: without a pin there is nothing for the check
    // under the map to judge, so the words can drift from the place unchallenged.
    // Listings from before the pin was required can reach this form without one —
    // the host places it once, here, and every later save is unaffected.
    if (lat == null || lng == null) {
      setError(t('errors.pinRequired'))
      return
    }
    // "Other" without a name is not "no resort" — see isResortNameMissing().
    if (!areaTyped && isResortNameMissing(resortId, resortOther)) {
      setError(t('errors.resortName.required'))
      return
    }
    // …and a box holding `@@@@@` is not a name. It used to submit, and a name with
    // no letters is stored as no resort at all. Same rule the API runs — see
    // lib/local/resort-core.ts.
    // Under a typed area the resort box is optional: judge it only if filled in.
    const resortProblem =
      (!areaTyped && resortId === OTHER_RESORT) || (areaTyped && resortOther.trim())
        ? checkResortName(resortOther)
        : null
    if (resortProblem) {
      setError(t(`errors.resortName.${resortProblem.code}`, { min: MIN_RESORT_NAME_LETTERS }))
      return
    }
    // The same floor and ceiling the create form and the API apply: a listing
    // edited down to 0 bedrooms — or up to 40 — would be the create bug arriving
    // through the other door. See lib/local/listing-capacity-policy.ts.
    //
    // Judged against the property type this SAVE will store, not the stored one,
    // because retyping a 6-bedroom Villa as a Cabin changes both halves of the
    // rule in one edit. A row that already exceeds its type's ceiling (there are
    // a handful, all created before this rule) is shown as it is and blocks Save
    // until the host corrects it — the same treatment a stored 0 gets.
    const capacity: Record<string, string> = { bedrooms, beds, bathrooms, guests: maxGuests }
    for (const field of CAPACITY_FIELDS) {
      const problem = checkListingCapacity(field, capacity[field], propertyType)
      if (problem) {
        // 'guests' is `fields.maxGuests` in the copy — the only field whose
        // policy name and label key differ.
        const labelKey = field === 'guests' ? 'maxGuests' : field
        // A ceiling that came from the property type says so by name, in the
        // reader's language — "Cabin" is stored in English but never shown that
        // way. The impersonal key covers beds/bathrooms/guests and any type
        // product's table does not name.
        const typeKey = propertyTypeKey(problem.propertyType)
        const code =
          problem.code === 'tooMany' && problem.propertyType ? 'tooManyForType' : problem.code
        setError(
          t(`errors.capacity.${code}`, {
            field: t(`fields.${labelKey}`),
            min: MIN_CAPACITY,
            max: problem.max,
            propertyType: typeKey ? t(`propertyTypes.${typeKey}`) : (problem.propertyType ?? ''),
          })
        )
        return
      }
    }
    // A Room must say whether its bathroom is private or shared — the same rule
    // the API runs (lib/local/listing-room-policy.ts).
    const roomProblem = checkRoomListing(propertyType, amenities)
    if (roomProblem) {
      setError(t(`errors.room.${roomProblem.code}`))
      return
    }
    // A weekend rate of 0 is a typo, not "no weekend rate" — clearing the field
    // is how you say that. Without this the patch would quietly save null.
    if (!weekendPriceOk) {
      setError(t('errors.weekendPriceInvalid'))
      return
    }
    // …and the days behind that rate have to leave a day that isn't the weekend,
    // or price_per_night is a number no night is ever charged — and to leave a
    // day that IS one, or the weekend rate is.
    if (!weekendSchedule.ok) {
      setError(t(`errors.weekendDays.${weekendSchedule.problem}`))
      return
    }
    // A seasonal month the host typed has to be a rate, for the same reason a
    // weekend rate does: the API drops a non-positive month silently, and a
    // dropped month looks exactly like one that was never set.
    if (!monthsCheck.ok) {
      setError(t(`errors.monthPrice.${monthsCheck.problem}`, { month: monthNames[monthsCheck.month - 1] }))
      return
    }
    if (!weekendMonthsCheck.ok) {
      setError(t('errors.monthWeekendPriceInvalid', { month: monthNames[weekendMonthsCheck.month - 1] }))
      return
    }
    if (!weeklyCheck.ok) {
      setError(t(`errors.stayDiscount.${weeklyCheck.problem}`, { field: t('fields.weeklyDiscount'), max: MAX_STAY_DISCOUNT }))
      return
    }
    if (!monthlyCheck.ok) {
      setError(t(`errors.stayDiscount.${monthlyCheck.problem}`, { field: t('fields.monthlyDiscount'), max: MAX_STAY_DISCOUNT }))
      return
    }
    if (!normalizeCheckTime(checkInTime) || !normalizeCheckTime(checkOutTime)) {
      setError(t('errors.checkTimeInvalid'))
      return
    }
    if (!dirty) return
    // Everything checks out — now tell the host what saving actually does.
    setConfirming(true)
  }

  async function save() {
    const body = buildPatch()
    if (!body) {
      setConfirming(false)
      return
    }
    setBusy(true)
    setError(null)
    try {
      // The replacement photo set stops fitting one request as soon as the host
      // adds photos to it: Vercel answers 413 over ~4.5 MB, before the API is
      // invoked, which is a failure with no sentence attached (see
      // lib/listing-photo-upload.ts — and note the `photosDirty` guard above,
      // which is the same wall met from the text-only side). The PATCH carries
      // the prefix of the set that fits and the tail is appended after it, which
      // is exactly where the append endpoint puts it — so deferring from the END
      // is what keeps the order the host arranged. A failure part-way still
      // throws: the whole edit is a replacement, so pressing Save again sends
      // the same set and converges rather than duplicating anything.
      const replacing = Array.isArray(body.images) ? (body.images as string[]) : null
      const doc = typeof body.ownership_doc === 'string' ? body.ownership_doc : ''
      // The fields WITHOUT the two big ones, so the body they produce can be measured.
      const rest: Record<string, unknown> = { ...body }
      delete rest.images
      delete rest.ownership_doc
      const plan = planPhotoUpload({
        photos: replacing ?? [],
        // `"ownership_doc":` and the comma around it, on top of the value itself.
        docBytes: doc ? bodyBytes(doc) + 16 : 0,
        fixedBytes: new TextEncoder().encode(JSON.stringify(rest)).length,
      })
      const first: Record<string, unknown> = { ...rest }
      if (replacing) first.images = plan.withRequest
      if (doc && !plan.docDeferred) first.ownership_doc = doc

      const res = await fetch(`/api/local/listings/${listing.id}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(first),
      })
      if (res.status === 401) {
        router.push('/login')
        return
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || tEdit('errors.saveFailed'))
      }
      // Every mutation answers with the updated listing, so the new status is
      // shown straight away — no refetch.
      let updated = (await res.json().catch(() => null)) as Listing | null

      for (const batch of plan.appended) {
        const appended = await fetch(`/api/local/listings/${listing.id}/images`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: batch }),
        })
        if (!appended.ok) {
          const err = await appended.json().catch(() => ({}))
          throw new Error(err.error || tEdit('errors.saveFailed'))
        }
        updated = (await appended.json().catch(() => null)) as Listing | null
      }

      if (plan.docDeferred && doc) {
        const patched = await fetch(`/api/local/listings/${listing.id}`, {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ownership_doc: doc }),
        })
        if (!patched.ok) {
          const err = await patched.json().catch(() => ({}))
          throw new Error(err.error || tEdit('errors.saveFailed'))
        }
        updated = (await patched.json().catch(() => null)) as Listing | null
      }
      setBusy(false)
      setConfirming(false)
      setSavedStatus(statusOf(updated?.approval_status))
      router.refresh()
      // Long enough to read the "Under review" chip, then back to the listings
      // screen where the same chip + filter are waiting.
      setTimeout(() => router.push('/host'), 1800)
    } catch (err) {
      setBusy(false)
      setConfirming(false)
      setError(err instanceof Error ? err.message : tEdit('errors.saveFailed'))
    }
  }

  // Same check the create form runs, for the same reason — a pin can also be
  // dragged into the wrong country here, on a listing that was already approved.
  // See listing-geo-policy.ts; it warns, it never blocks the save.
  const pinProblem = checkListingPin({ lat, lng, country, region: areaValue })
  const pinProblemPlace = pinProblem
    ? (() => {
        const known = REGIONS.find((r) => r.value === pinProblem.scope)
        return known ? t(`regions.${known.key}`) : pinProblem.scope
      })()
    : ''
  const pinProblemText = pinProblem
    ? t(`pinMismatch.${pinProblem.code}`, { place: pinProblemPlace })
    : ''

  return (
    <form
      onSubmit={onSubmit}
      style={{
        background: '#fff',
        borderRadius: 24,
        border: `1px solid rgba(42,34,32,0.06)`,
        boxShadow: '0 6px 24px rgba(42,34,32,0.07)',
        padding: '28px 26px',
      }}
    >
      <style>{`
        @media (max-width: 560px) {
          .qk-edit-row { grid-template-columns: 1fr !important; }
        }
        /* Reorder arrows point the other way when the page is right-to-left. */
        [dir="rtl"] .qk-photo-move { transform: scaleX(-1); }
      `}</style>

      <div style={fieldWrap}>
        <label style={label} htmlFor="edit-title">{t('fields.title')}<Req /></label>
        <input
          id="edit-title"
          style={input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('placeholders.title')}
          // The policy already refuses a longer title on submit; capping the
          // field means the host is stopped as they type instead of after.
          maxLength={MAX_TITLE_LENGTH}
          required
        />
      </div>

      <div style={fieldWrap}>
        <label style={label} htmlFor="edit-desc">{t('fields.description')}<Req /></label>
        <textarea
          id="edit-desc"
          style={{ ...input, minHeight: 96, resize: 'vertical' }}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('placeholders.description')}
        />
      </div>

      <div className="qk-edit-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, ...fieldWrap }}>
        <div style={{ position: 'relative' }}>
          <label style={label} htmlFor="edit-location">{t('fields.location')}<Req /></label>
          <input
            id="edit-location"
            style={input}
            value={location}
            onChange={(e) => onLocationChange(e.target.value)}
            onFocus={() => { if (location.trim().length >= 2) { setPlaceOpen(true); runPlaceSearch(location) } }}
            onBlur={() => {
              if (placeBlurRef.current) clearTimeout(placeBlurRef.current)
              placeBlurRef.current = setTimeout(() => setPlaceOpen(false), 150)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (placeResults[0]) pickPlace(placeResults[0])
                else geocodeLocation()
              } else if (e.key === 'Escape') {
                setPlaceOpen(false)
              }
            }}
            placeholder={t('placeholders.location')}
            autoComplete="off"
            role="combobox"
            aria-expanded={placeOpen}
          />
          {placeOpen && placeResults.length > 0 && (
            <ul style={dropdownStyle}>
              {placeResults.map((h, i) => (
                <li
                  key={`${h.lat},${h.lon},${i}`}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pickPlace(h)
                  }}
                  style={{ padding: '8px 10px', borderRadius: 8, cursor: 'pointer' }}
                >
                  <div style={{ fontWeight: 600, fontSize: 13.5, color: C.ink }}>{h.short}</div>
                  <div style={{ fontSize: 12, color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {h.label}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p style={{ margin: '6px 0 0', fontSize: 12, color: C.muted }}>{t('searchHint')}</p>
        </div>
        <div>
          <label style={label} htmlFor="edit-country">{t('fields.country')}</label>
          <select
            id="edit-country"
            style={input}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            {countryOptions.map((c) => (
              <option key={c.code || c.name} value={c.name}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Curated browse area — the chips guests filter by (same four on mobile). */}
      <div style={fieldWrap}>
        <label style={label} htmlFor="edit-region">{t('fields.region')}<Req /></label>
        <select
          id="edit-region"
          style={input}
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        >
          <option value="">{t('regionNone')}</option>
          {REGIONS.map((r) => (
            <option key={r.value} value={r.value}>{t(`regions.${r.key}`)}</option>
          ))}
          <option value={OTHER_AREA}>{t('regionOther')}</option>
        </select>
        {areaTyped && (
          <input
            style={{ ...input, marginTop: 8 }}
            value={regionOther}
            onChange={(e) => setRegionOther(e.target.value)}
            placeholder={t('regionOtherPlaceholder')}
            maxLength={60}
            required
          />
        )}
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: C.muted }}>
          {areaTyped ? t('regionOtherHint') : t('regionHint')}
        </p>
      </div>

      {/* Resort / compound — narrowed to the chosen region. */}
      <div style={fieldWrap}>
        <label style={label} htmlFor="edit-resort">{t('fields.resort')}</label>
        {areaTyped ? (
          // A typed area has no catalog: only an optional free-text resort name.
          <input
            id="edit-resort"
            style={input}
            value={resortOther}
            onChange={(e) => setResortOther(e.target.value)}
            placeholder={t('resortOtherPlaceholder')}
            maxLength={120}
          />
        ) : (
          <select
            id="edit-resort"
            style={input}
            value={resortId}
            onChange={(e) => setResortId(e.target.value)}
          >
            <option value="">{t('resortNone')}</option>
            {resorts
              .filter((r) => !region || r.region === region)
              .map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            <option value={OTHER_RESORT}>{t('resortOther')}</option>
          </select>
        )}
        {!areaTyped && resortId === OTHER_RESORT && (
          <input
            style={{ ...input, marginTop: 8 }}
            value={resortOther}
            onChange={(e) => setResortOther(e.target.value)}
            placeholder={t('resortOtherPlaceholder')}
            maxLength={120}
            required
          />
        )}
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: C.muted }}>
          {resortId === OTHER_RESORT || areaTyped ? t('resortOtherHint') : t('resortHint')}
        </p>
      </div>

      {/* Map pin — sets lat/lng; guests see an approximate area, not the exact pin. */}
      <div style={fieldWrap}>
        <label style={label}>{t('fields.pinLocation')}<Req /></label>
        <LocationPickerMap lat={lat} lng={lng} onChange={onPinChange} />
        <p
          role="status"
          style={{
            margin: '6px 0 0',
            fontSize: 12.5,
            color: geo === 'fail' || geo === 'nameFail' ? C.burgundy : C.muted,
          }}
        >
          {geo === 'locating'
            ? t('locating')
            : geo === 'fail'
            ? t('geocodeFail')
            : geo === 'naming'
            ? t('pinNaming')
            : geo === 'nameFail'
            ? t('pinNameFail')
            : lat != null && lng != null
            ? t('pinSet', { lat: lat.toFixed(4), lng: lng.toFixed(4) })
            : t('pinHint')}
        </p>
        {pinProblemText ? (
          <p
            role="status"
            style={{
              margin: '8px 0 0',
              padding: '10px 12px',
              borderRadius: 12,
              background: '#FBEEEF',
              border: `1px solid ${C.burgundy}33`,
              fontSize: 12.5,
              lineHeight: 1.5,
              color: C.burgundy,
              fontWeight: 600,
            }}
          >
            {pinProblemText}
          </p>
        ) : null}
      </div>

      <div className="qk-edit-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, ...fieldWrap }}>
        <div>
          <label style={label} htmlFor="edit-price">{t('fields.price')}<Req /></label>
          {/* Text, not number: a number input refuses Arabic digits before React sees them. */}
          <input
            id="edit-price"
            style={input}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={price}
            onChange={(e) => setPrice(toAsciiPrice(e.target.value))}
            placeholder="1200"
            required
          />
          <GuestPriceHint value={price} rate={commissionRate} currency={currency} />
        </div>
        <div>
          <label style={label} htmlFor="edit-currency">{t('fields.currency')}</label>
          <select
            id="edit-currency"
            style={input}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {currencyOptions.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Cancellation policy. Refunds honour this per listing, so the copy states
          the actual ladder rather than a vague label. Changing it applies to FUTURE
          bookings only — every reservation carries the policy it was taken under. */}
      <div style={fieldWrap}>
        <label style={label} htmlFor="edit-cancellation">{t('fields.cancellationPolicy')}</label>
        <select
          id="edit-cancellation"
          style={input}
          value={cancellationPolicy}
          onChange={(e) => setCancellationPolicy(toPolicy(e.target.value))}
        >
          {CANCELLATION_POLICIES.map((p) => (
            <option key={p} value={p}>{t(`cancellationPolicies.${p}`)}</option>
          ))}
        </select>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: C.muted }}>
          {t(`cancellationPolicyHints.${cancellationPolicy}`)}
        </p>
        {/* `tEdit`, not `t` — this line is the one piece of the policy block that
            is specific to editing, and it lives under hostPage.edit. Read off the
            create namespace it resolved to nothing, and next-intl throws on a
            missing message during a server render, which took the whole page
            down with "Something went sideways". */}
        <p style={{ margin: '4px 0 0', fontSize: 12, color: C.muted }}>
          {tEdit('cancellationPolicyExisting')}
        </p>
      </div>

      {/* Check-in / check-out times — required. */}
      <div style={{ ...fieldWrap, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 160px' }}>
          <label style={label} htmlFor="edit-check-in-time">{t('fields.checkInTime')}</label>
          <input
            id="edit-check-in-time"
            type="time"
            required
            style={input}
            value={checkInTime}
            onChange={(e) => setCheckInTime(e.target.value)}
          />
        </div>
        <div style={{ flex: '1 1 160px' }}>
          <label style={label} htmlFor="edit-check-out-time">{t('fields.checkOutTime')}</label>
          <input
            id="edit-check-out-time"
            type="time"
            required
            style={input}
            value={checkOutTime}
            onChange={(e) => setCheckOutTime(e.target.value)}
          />
        </div>
      </div>

      {/* Weekend pricing (optional, configurable days) */}
      <div style={fieldWrap}>
        <label style={label} htmlFor="edit-weekend">{t('fields.weekendPrice')}</label>
        {/* Text, not number: a number input refuses Arabic digits before React sees them. */}
        <input
          id="edit-weekend"
          style={input}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={weekendPrice}
          onChange={(e) => setWeekendPrice(toAsciiPrice(e.target.value))}
          placeholder={t('placeholders.weekendPrice')}
        />
        <GuestPriceHint value={weekendPrice} rate={commissionRate} currency={currency} />
        <p style={{ margin: '8px 0 8px', fontSize: 12.5, color: C.muted }}>{t('fields.weekendDays')}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {WEEKDAY_KEYS.map((k, day) => {
            const on = weekendDays.includes(day)
            const locked = !on && weekendDaysFull
            return (
              <button
                key={k}
                type="button"
                onClick={() => toggleWeekendDay(day)}
                aria-pressed={on}
                disabled={locked}
                title={locked ? t('errors.weekendDays.wholeWeek') : undefined}
                style={{
                  padding: '7px 12px',
                  borderRadius: 999,
                  fontSize: 13,
                  fontWeight: 600,
                  fontFamily: 'inherit',
                  cursor: locked ? 'not-allowed' : 'pointer',
                  opacity: locked ? 0.45 : 1,
                  border: `1px solid ${on ? C.burgundy : 'rgba(42,34,32,0.16)'}`,
                  background: on ? C.burgundy : '#fff',
                  color: on ? '#fff' : C.ink,
                }}
              >
                {t(`weekdays.${k}`)}
              </button>
            )
          })}
        </div>
        {weekendDaysFull && (
          <p style={{ margin: '8px 0 0', fontSize: 12.5, color: C.muted }}>
            {t('errors.weekendDays.wholeWeek')}
          </p>
        )}
        {weekendDaysMissing && (
          <p style={{ margin: '8px 0 0', fontSize: 12.5, color: C.burgundy }}>
            {t('errors.weekendDays.noDaysChosen')}
          </p>
        )}
      </div>

      {/* Seasonal pricing — same fields, same order and same copy as the create
          form, so a host editing sees the page they filled in. */}
      <div style={fieldWrap}>
        <label style={label}>{t('fields.seasonalPricing')}</label>
        <SeasonalPricingFields
          values={monthlyPrices}
          onChange={setMonthPrice}
          weekendValues={monthlyWeekendPrices}
          onWeekendChange={setMonthWeekendPrice}
          weekendPrice={weekendPrice}
          currency={currency}
          commissionRate={commissionRate}
          idPrefix="edit-"
          inputStyle={input}
        />
      </div>

      {/* Length-of-stay discounts */}
      <div style={fieldWrap}>
        <label style={label}>{t('fields.stayDiscounts')}</label>
        <StayDiscountFields
          weekly={weeklyDiscount}
          monthly={monthlyDiscount}
          onWeekly={setWeeklyDiscount}
          onMonthly={setMonthlyDiscount}
          idPrefix="edit-"
          inputStyle={input}
        />
      </div>

      <div className="qk-edit-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12, ...fieldWrap }}>
        <div>
          <label style={label} htmlFor="edit-bedrooms">{t('fields.bedrooms')}<Req /></label>
          {/* `max` tracks the property type chosen below, so the spinner stops
              where the rule does. A stored count already above it stays in the
              field and is refused on Save rather than silently rewritten. */}
          <input id="edit-bedrooms" style={input} type="number" min="1" max={maxListingCapacity('bedrooms', propertyType)} step="1" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} />
        </div>
        <div>
          <label style={label} htmlFor="edit-beds">{t('fields.beds')}<Req /></label>
          <input id="edit-beds" style={input} type="number" min="1" max={maxListingCapacity('beds')} step="1" value={beds} onChange={(e) => setBeds(e.target.value)} />
        </div>
        <div>
          <label style={label} htmlFor="edit-baths">{t('fields.bathrooms')}<Req /></label>
          <input id="edit-baths" style={input} type="number" min="1" max={maxListingCapacity('bathrooms')} step="1" value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} />
        </div>
        <div>
          <label style={label} htmlFor="edit-guests">{t('fields.maxGuests')}<Req /></label>
          <input id="edit-guests" style={input} type="number" min="1" max={maxListingCapacity('guests')} step="1" value={maxGuests} onChange={(e) => setMaxGuests(e.target.value)} />
        </div>
      </div>

      {/* Property type — icon grid */}
      <div style={fieldWrap}>
        <label style={label}>{t('fields.propertyType')}<Req /></label>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
            gap: 10,
          }}
        >
          {propertyOptions.map((p) => {
            const on = propertyType === p.value
            const Icon = p.Icon
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => {
                  setPropertyType(p.value)
                  // A room IS the one bedroom (capacity table: room 1).
                  if (isRoomPropertyType(p.value)) setBedrooms('1')
                }}
                aria-pressed={on}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 7,
                  padding: '14px 8px',
                  borderRadius: 14,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 12.5,
                  fontWeight: 600,
                  border: `1px solid ${on ? C.burgundy : 'rgba(42,34,32,0.14)'}`,
                  background: on ? 'rgba(91,15,22,0.06)' : '#fff',
                  color: on ? C.burgundy : C.ink,
                }}
              >
                <Icon size={22} strokeWidth={1.8} color={on ? C.burgundy : C.muted} />
                {p.key ? t(`propertyTypes.${p.key}`) : p.value}
              </button>
            )
          })}
        </div>
      </div>

      {/* A single room has to say whether its bathroom is private or shared. */}
      {isRoomPropertyType(propertyType) && (
        <RoomBathroomPicker amenities={amenities} onChange={setAmenities} labelStyle={label} />
      )}

      {/* Amenities — the same catalog (and the same stored values) as iOS/Android */}
      <div style={fieldWrap}>
        <label style={label}>{t('fields.amenities')}</label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {amenityOptions.map((a) => {
            const on = amenities.some((x) => x.toLowerCase() === a.value.toLowerCase())
            const Icon = a.Icon
            return (
              <button
                key={a.value}
                type="button"
                onClick={() => toggleAmenity(a.value)}
                aria-pressed={on}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '8px 14px',
                  borderRadius: 999,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: 13,
                  fontWeight: 600,
                  border: `1px solid ${on ? C.burgundy : 'rgba(42,34,32,0.16)'}`,
                  background: on ? C.burgundy : '#fff',
                  color: on ? '#fff' : C.ink,
                }}
              >
                {Icon && <Icon size={15} strokeWidth={1.9} />}
                {a.key ? t(`amenities.${a.key}`) : a.value}
              </button>
            )
          })}
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 12.5, color: C.muted }}>{t('amenitiesHint')}</p>
      </div>

      {/* Photos — add, remove, reorder and pick the cover, up to MAX_WEB_LISTING_PHOTOS */}
      <div style={fieldWrap}>
        <label style={label}>{t('fields.photos')}<Req /></label>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          onChange={onPickFiles}
          style={{ display: 'none' }}
        />
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={photoBusy || photos.length >= MAX_WEB_LISTING_PHOTOS}
            style={{
              padding: '10px 18px',
              borderRadius: 12,
              border: `1px solid ${C.tan}`,
              background: C.cream,
              color: C.burgundy,
              fontWeight: 700,
              fontSize: 14,
              fontFamily: 'inherit',
              cursor: photoBusy || photos.length >= MAX_WEB_LISTING_PHOTOS ? 'default' : 'pointer',
              opacity: photoBusy || photos.length >= MAX_WEB_LISTING_PHOTOS ? 0.6 : 1,
            }}
          >
            {photoBusy ? t('photosProcessing') : t('photosCta')}
          </button>
          <span style={{ fontSize: 12.5, color: C.muted }}>
            {t('photosCount', { count: photos.length, max: MAX_WEB_LISTING_PHOTOS })}
          </span>
        </div>

        {photos.length > 0 && (
          <div
            style={{
              marginTop: 12,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
              gap: 10,
            }}
          >
            {photos.map((src, i) => (
              <div key={`${i}-${src.slice(0, 32)}`} style={{ position: 'relative', aspectRatio: '1 / 1', borderRadius: 12, overflow: 'hidden', background: C.tan }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                {i === 0 && (
                  <span style={{ position: 'absolute', top: 6, insetInlineStart: 6, background: 'rgba(91,15,22,0.92)', color: '#fff', fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 999 }}>
                    {t('photosCover')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  aria-label={t('photosRemove')}
                  style={{
                    position: 'absolute', top: 5, insetInlineEnd: 5, width: 22, height: 22, borderRadius: 999,
                    border: 'none', background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 14, lineHeight: 1,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  ×
                </button>
                {/* Reorder + cover controls. Order in this array IS display order,
                    so moving a photo to the front is exactly "make it the cover". */}
                <div
                  style={{
                    position: 'absolute', insetInline: 0, bottom: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                    padding: '5px 4px', background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.55) 55%)',
                  }}
                >
                  <PhotoControl
                    label={t('photosMoveEarlier')}
                    disabled={i === 0}
                    onClick={() => movePhoto(i, i - 1)}
                    glyph="‹"
                  />
                  {i !== 0 && (
                    <PhotoControl
                      label={t('photosSetCover')}
                      onClick={() => movePhoto(i, 0)}
                      glyph="★"
                      wide
                    />
                  )}
                  <PhotoControl
                    label={t('photosMoveLater')}
                    disabled={i === photos.length - 1}
                    onClick={() => movePhoto(i, i + 1)}
                    glyph="›"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        <p style={{ margin: '8px 0 0', fontSize: 12.5, color: C.muted }}>{t('photosReorderHint')}</p>
      </div>

      {/* Ownership document — uploading a new one re-queues the listing for review. */}
      <OwnershipDocField
        value={ownershipDoc}
        onChange={setOwnershipDoc}
        onError={setError}
        idPrefix="edit"
        hasExistingDoc={hasOwnershipDoc}
      />

      {error && (
        <p role="alert" style={{ margin: '0 0 14px', fontSize: 13.5, color: '#b3261e', fontWeight: 600 }}>
          {error}
        </p>
      )}

      {/* What saving actually does — shown BEFORE the host commits to it. */}
      {!savedStatus && (
        <div
          style={{
            margin: '0 0 18px',
            background: '#fff7e6',
            border: '1px solid rgba(154,107,0,0.28)',
            borderRadius: 16,
            padding: '14px 16px',
          }}
        >
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: '#8a6d1b' }}>
            {tEdit('reviewWarning.title')}
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 13.5, lineHeight: 1.55, color: C.ink }}>
            {tEdit('reviewWarning.body')}
          </p>
        </div>
      )}

      {/* Saved: the same "Under review" chip the listings screen shows. */}
      {savedStatus && (
        <div
          role="status"
          style={{
            margin: '0 0 18px',
            background: C.cream,
            border: `1px solid ${C.tan}`,
            borderRadius: 16,
            padding: '14px 16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 800, color: '#177245' }}>{tEdit('saved.title')}</span>
            <ListingStatusChip status={savedStatus} label={statusLabel[savedStatus]} />
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.55, color: C.ink }}>
            {savedStatus === 'pending' ? tEdit('saved.body') : tEdit('saved.bodyLive')}
          </p>
          <a href="/host" style={{ display: 'inline-block', marginTop: 10, color: C.burgundy, fontWeight: 700, fontSize: 13.5 }}>
            {tEdit('saved.cta')}
          </a>
        </div>
      )}

      {/* Two-step save: confirm the trip back through moderation. */}
      {confirming && !savedStatus && (
        <div
          style={{
            margin: '0 0 18px',
            background: '#fff',
            border: `1px solid ${C.burgundy}`,
            borderRadius: 16,
            padding: '16px 18px',
            boxShadow: '0 8px 24px rgba(91,15,22,0.10)',
          }}
        >
          <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.burgundy }}>{tEdit('confirm.title')}</p>
          <p style={{ margin: '6px 0 14px', fontSize: 13.5, lineHeight: 1.55, color: C.ink }}>
            {tEdit('confirm.body')}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={save}
              disabled={busy}
              style={{
                background: C.burgundy,
                color: '#fff',
                border: 'none',
                borderRadius: 999,
                padding: '11px 24px',
                fontWeight: 700,
                fontSize: 14.5,
                fontFamily: 'inherit',
                cursor: busy ? 'default' : 'pointer',
                opacity: busy ? 0.7 : 1,
              }}
            >
              {busy ? tEdit('saving') : tEdit('confirm.cta')}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              style={{
                background: '#fff',
                color: C.ink,
                border: `1px solid rgba(42,34,32,0.16)`,
                borderRadius: 999,
                padding: '11px 20px',
                fontWeight: 700,
                fontSize: 14.5,
                fontFamily: 'inherit',
                cursor: busy ? 'default' : 'pointer',
              }}
            >
              {tEdit('confirm.cancel')}
            </button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="submit"
          disabled={busy || !dirty || !!savedStatus}
          style={{
            background: C.burgundy,
            color: '#fff',
            border: 'none',
            borderRadius: 999,
            padding: '12px 30px',
            fontWeight: 700,
            fontSize: 15,
            cursor: busy || !dirty || savedStatus ? 'default' : 'pointer',
            opacity: busy || !dirty || savedStatus ? 0.55 : 1,
            fontFamily: 'inherit',
          }}
        >
          {busy ? tEdit('saving') : tEdit('save')}
        </button>
        <a href="/host" style={{ color: C.muted, textDecoration: 'none', fontWeight: 600, fontSize: 14.5 }}>
          {t('cancel')}
        </a>
        {!dirty && !savedStatus && (
          <span style={{ fontSize: 13, color: C.muted }}>{tEdit('noChanges')}</span>
        )}
      </div>
      {/* Where the listing stands right now, in the host's own vocabulary. */}
      {!savedStatus && (
        <p style={{ margin: '14px 0 0', fontSize: 12.5, color: C.muted, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {tEdit('statusLabel')}
          <ListingStatusChip status={currentStatus} label={statusLabel[currentStatus]} />
        </p>
      )}
    </form>
  )
}

/** One small overlay button on a photo tile (reorder / set cover). */
function PhotoControl({
  label,
  glyph,
  onClick,
  disabled = false,
  wide = false,
}: {
  label: string
  glyph: string
  onClick: () => void
  disabled?: boolean
  wide?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={wide ? undefined : 'qk-photo-move'}
      style={{
        minWidth: 22,
        height: 22,
        padding: wide ? '0 8px' : 0,
        borderRadius: 999,
        border: 'none',
        background: disabled ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.55)',
        color: '#fff',
        fontSize: 13,
        lineHeight: 1,
        fontFamily: 'inherit',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {glyph}
    </button>
  )
}
