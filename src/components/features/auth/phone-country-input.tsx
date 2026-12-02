'use client'

// A phone field with a searchable country-code picker in front of it.
//
// Used wherever an account gives its phone number: email sign-up (Guest and
// Host), Google "Complete your account", the host application and Edit profile.
// The form still sees one string — `+<dial> <national>` from joinPhone — so
// every existing check (phone-core's `normalizePhone`, the API's copy of it)
// runs unchanged and stores the same value a fully typed number would.
//
// The picker is a Radix popover: a search box and a list of every country with
// its flag and dialing code, searchable by name (in the page's language or in
// English), ISO code or the code itself. Arrow keys move, Enter picks, Escape
// closes. On a phone the panel takes the screen width minus a gutter.
import { useId, useMemo, useRef, useState } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { useLocale, useTranslations } from 'next-intl'
import { MAX_PHONE_CHARS, filterPhoneInput } from '@/lib/local/phone-core'
import {
  DEFAULT_COUNTRY,
  DIAL_COUNTRIES,
  countryByIso,
  flagEmoji,
  joinPhone,
  searchCountries,
  splitPhone,
  type SearchableCountry,
} from '@/lib/local/phone-country-core'

const C = {
  burgundy: '#5B0F16',
  cream: '#F6F1E6',
  tan: '#EFE6D8',
  ink: '#2A2220',
  muted: '#6B6055',
}

interface Props {
  id: string
  value: string
  onChange: (value: string) => void
  /** The form's own input style — border, radius, background, font — applied
   *  to the whole group so it sits in the form like the field it replaces. */
  fieldStyle: React.CSSProperties
  invalid?: boolean
  disabled?: boolean
  required?: boolean
  placeholder?: string
  'aria-describedby'?: string
}

function useCountries(locale: string): SearchableCountry[] {
  return useMemo(() => {
    const local = safeDisplayNames(locale)
    const english = safeDisplayNames('en')
    const list = DIAL_COUNTRIES.map((c) => ({
      ...c,
      name: local?.of(c.iso) ?? english?.of(c.iso) ?? c.iso,
      englishName: english?.of(c.iso) ?? c.iso,
    }))
    const collator = new Intl.Collator(locale)
    list.sort((a, b) =>
      a.iso === DEFAULT_COUNTRY ? -1 : b.iso === DEFAULT_COUNTRY ? 1 : collator.compare(a.name, b.name)
    )
    return list
  }, [locale])
}

function safeDisplayNames(locale: string): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' })
  } catch {
    return null
  }
}

export function PhoneCountryInput({
  id,
  value,
  onChange,
  fieldStyle,
  invalid,
  disabled,
  required,
  placeholder,
  'aria-describedby': describedBy,
}: Props) {
  const t = useTranslations('phoneCountry')
  const locale = useLocale()
  const countries = useCountries(locale)
  const listId = useId()
  const phoneRef = useRef<HTMLInputElement>(null)

  const [parts, setParts] = useState(() => splitPhone(value))
  // Re-read the value when the form changes it from outside (a profile that
  // loads after mount, a reset) — but not for our own echo, which would undo
  // a trunk 0 the user can still see.
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    if (value !== joinPhone(parts.iso, parts.national)) setParts(splitPhone(value, parts.iso))
  }

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  const results = useMemo(() => searchCountries(countries, query), [countries, query])
  const selected = countryByIso(parts.iso) ?? countryByIso(DEFAULT_COUNTRY)!
  const selectedName = countries.find((c) => c.iso === selected.iso)?.name ?? selected.iso

  function emit(next: { iso: string; national: string }) {
    setParts(next)
    const joined = joinPhone(next.iso, next.national)
    setSeen(joined)
    onChange(joined)
  }

  function pick(c: SearchableCountry) {
    emit({ iso: c.iso, national: parts.national })
    setOpen(false)
    // Straight on to the number — the next thing anyone does after a code.
    requestAnimationFrame(() => phoneRef.current?.focus())
  }

  function onNational(raw: string) {
    const typed = filterPhoneInput(raw)
    // A full international number pasted or typed into the box picks its own
    // country, so `+966 50…` lands on Saudi Arabia instead of `+20 966…`.
    if (typed.startsWith('+') || typed.replace(/\s/g, '').startsWith('00')) {
      const split = splitPhone(typed, parts.iso)
      if (countryByIso(split.iso) && split.national !== typed.replace(/\D/g, '')) {
        emit(split)
        return
      }
    }
    // Not a known code yet (`+9` on the way to `+966`): keep the `+` visible so
    // the next digit can complete it.
    emit({ iso: parts.iso, national: typed })
  }

  function moveActive(delta: number) {
    if (!results.length) return
    const next = (active + delta + results.length) % results.length
    setActive(next)
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }

  const border = invalid ? `1px solid ${C.burgundy}` : fieldStyle.border

  return (
    <div
      dir="ltr"
      style={{
        ...fieldStyle,
        border,
        display: 'flex',
        alignItems: 'stretch',
        padding: 0,
        overflow: 'hidden',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Popover.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (o) {
            setQuery('')
            setActive(Math.max(0, countries.findIndex((c) => c.iso === selected.iso)))
          }
        }}
      >
        <Popover.Trigger asChild disabled={disabled}>
          <button
            type="button"
            aria-label={t('trigger', { country: selectedName, dial: `+${selected.dial}` })}
            aria-haspopup="listbox"
            aria-expanded={open}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              flex: 'none',
              padding: '0 10px 0 14px',
              border: 'none',
              borderInlineEnd: '1px solid rgba(42,34,32,0.12)',
              background: 'transparent',
              color: C.ink,
              font: 'inherit',
              fontSize: fieldStyle.fontSize,
              cursor: disabled ? 'default' : 'pointer',
              minHeight: 44,
            }}
          >
            <span aria-hidden style={{ fontSize: '1.25em', lineHeight: 1 }}>{flagEmoji(selected.iso)}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>+{selected.dial}</span>
            <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" style={{ color: C.muted }}>
              <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            onOpenAutoFocus={(e) => {
              // Focus the search box, not the first focusable in the panel.
              e.preventDefault()
              ;(e.currentTarget as HTMLElement).querySelector('input')?.focus()
              requestAnimationFrame(() =>
                listRef.current?.children[active]?.scrollIntoView({ block: 'center' })
              )
            }}
            style={{
              zIndex: 60,
              width: 'min(360px, calc(100vw - 24px))',
              background: '#fff',
              color: C.ink,
              border: `1px solid ${C.tan}`,
              borderRadius: 16,
              boxShadow: '0 12px 32px rgba(42,34,32,0.16)',
              padding: 8,
              fontFamily: '"DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif',
            }}
          >
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActive(0)
                listRef.current?.scrollTo({ top: 0 })
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1) }
                else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1) }
                else if (e.key === 'Enter') {
                  e.preventDefault()
                  if (results[active]) pick(results[active])
                }
              }}
              placeholder={t('search')}
              aria-label={t('search')}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={results[active] ? `${listId}-${results[active].iso}` : undefined}
              autoComplete="off"
              spellCheck={false}
              dir="auto"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                // 16px keeps iOS Safari from zooming the page on focus.
                fontSize: 16,
                fontFamily: 'inherit',
                padding: '10px 12px',
                border: `1px solid ${C.tan}`,
                borderRadius: 12,
                background: C.cream,
                color: C.ink,
                outline: 'none',
                marginBottom: 6,
              }}
            />
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={t('label')}
              dir={locale === 'ar' ? 'rtl' : 'ltr'}
              style={{
                listStyle: 'none',
                margin: 0,
                padding: 0,
                maxHeight: 'min(300px, 45vh)',
                overflowY: 'auto',
                overscrollBehavior: 'contain',
              }}
            >
              {results.map((c, i) => {
                const isSelected = c.iso === selected.iso
                return (
                  <li
                    key={c.iso}
                    id={`${listId}-${c.iso}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseMove={() => i !== active && setActive(i)}
                    onClick={() => pick(c)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 10px',
                      minHeight: 44,
                      boxSizing: 'border-box',
                      borderRadius: 10,
                      cursor: 'pointer',
                      background: i === active ? C.tan : 'transparent',
                      fontWeight: isSelected ? 700 : 400,
                      fontSize: 14.5,
                    }}
                  >
                    <span aria-hidden style={{ fontSize: 20, lineHeight: 1, flex: 'none' }}>{flagEmoji(c.iso)}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.name}
                    </span>
                    <span dir="ltr" style={{ flex: 'none', color: C.muted, fontVariantNumeric: 'tabular-nums' }}>
                      +{c.dial}
                    </span>
                  </li>
                )
              })}
              {!results.length && (
                <li role="presentation" style={{ padding: '14px 10px', color: C.muted, fontSize: 14 }}>
                  {t('noResults', { query })}
                </li>
              )}
            </ul>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <input
        ref={phoneRef}
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        required={required}
        maxLength={MAX_PHONE_CHARS}
        value={parts.national}
        disabled={disabled}
        onChange={(e) => onNational(e.target.value)}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        placeholder={placeholder ?? (selected.iso === 'EG' ? '10 1234 5678' : undefined)}
        style={{
          flex: 1,
          minWidth: 0,
          border: 'none',
          outline: 'none',
          background: 'transparent',
          color: C.ink,
          font: 'inherit',
          fontSize: fieldStyle.fontSize,
          padding: fieldStyle.padding ?? '12px 14px',
          paddingInlineStart: 12,
        }}
      />
    </div>
  )
}
