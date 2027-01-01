// Which listing a booking or a payment is for: the cover photo and the title,
// linked to the listing page. Shared by the host's reservations and earnings.
//
// No 'use client' and no hooks, so the earnings page can stay a server component.
import type { CSSProperties } from 'react'

const TAN = '#EFE6D8'

const row: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  minWidth: 0,
  color: 'inherit',
  textDecoration: 'none',
}

export function ListingLink({
  listingId,
  image,
  title,
  size = 56,
}: {
  listingId?: string | null
  image?: string | null
  title: string
  size?: number
}) {
  const box: CSSProperties = { width: size, height: size, borderRadius: 12, background: TAN, flex: '0 0 auto' }
  const body = (
    <>
      {image ? (
        // The title beside it already names the listing, so the photo is decorative.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" width={size} height={size} loading="lazy" style={{ ...box, objectFit: 'cover' }} />
      ) : (
        <span aria-hidden style={{ ...box, display: 'inline-block' }} />
      )}
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{title}</span>
    </>
  )
  // A backend that does not send the id yet still gets the photo and the name.
  return listingId ? (
    <a href={`/explore/${listingId}`} style={row}>
      {body}
    </a>
  ) : (
    <span style={row}>{body}</span>
  )
}
