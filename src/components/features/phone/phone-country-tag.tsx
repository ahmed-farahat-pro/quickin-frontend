'use client'

// The country a displayed phone number belongs to — "🇪🇬 Egypt · " — printed in
// front of the number wherever one is SHOWN (not typed): the guest's number on a
// host's confirmed booking, the host's number on a paid one, the host
// application summary and the /ops console.
//
// The country comes from the number's dialing code (`countryForPhone` in
// phone-country-core, the same table as the picker). When the number is masked
// the code is gone, so the caller passes the server's `iso` instead. Nothing
// known → nothing rendered, and the number stands alone.
//
// The name is the page's language via `Intl.DisplayNames`, like the picker;
// /ops is English-only and passes `locale="en"`.
import { useMemo } from 'react'
import { useLocale } from 'next-intl'
import { countryByIso, countryForPhone, flagEmoji } from '@/lib/local/phone-country-core'

interface Props {
  /** The number as shown. Ignored when `iso` is given. */
  phone?: string | null
  /** ISO code from the server, for a masked number that no longer carries its code. */
  iso?: string | null
  /** Override the page language (the English-only /ops console). */
  locale?: string
  /** What separates the country from the number that follows. Default " · ". */
  separator?: string
  style?: React.CSSProperties
}

export function PhoneCountryTag({ phone, iso, locale, separator = ' · ', style }: Props) {
  const pageLocale = useLocale()
  const lang = locale ?? pageLocale
  const country = iso ? countryByIso(iso) : countryForPhone(phone)
  const name = useMemo(() => {
    if (!country) return null
    try {
      return new Intl.DisplayNames([lang], { type: 'region' }).of(country.iso) ?? country.iso
    } catch {
      return country.iso
    }
  }, [country, lang])
  if (!country || !name) return null
  return (
    <span style={style}>
      <span aria-hidden="true">{flagEmoji(country.iso)}</span> {name}
      {separator}
    </span>
  )
}
