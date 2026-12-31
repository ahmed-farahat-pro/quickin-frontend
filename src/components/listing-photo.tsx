'use client'

// A listing photo, resized for the slot it fills. Hosts upload originals of up to
// ~700 KB; a card needs a fraction of that. Falls back to a stock photo if the
// source fails, like the plain <img> tags it replaced.
import { useState } from 'react'
import Image, { type ImageProps } from 'next/image'
import { isOptimizablePhoto } from '@/lib/photo-host'

export const FALLBACK_PHOTO =
  'https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=1200&q=80'

export function ListingPhoto({ src, alt, ...props }: Omit<ImageProps, 'src'> & { src: string | null | undefined }) {
  const [failed, setFailed] = useState<string | null>(null)
  const url = !src || failed === src ? FALLBACK_PHOTO : src
  return (
    <Image
      {...props}
      src={url}
      alt={alt}
      unoptimized={!isOptimizablePhoto(url)}
      onError={() => { if (src && url === src) setFailed(src) }}
    />
  )
}
