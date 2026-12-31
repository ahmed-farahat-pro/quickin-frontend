// The one remote host whose photos go through Next's image optimizer: our Vercel
// Blob store. Named exactly, not `*.public.blob…`, because a wildcard would let
// anyone resize images from their own store on our bill. If the store is ever
// replaced, photos keep working (served as-is) until this is updated.
export const PHOTO_HOST = '6oracvmz9k6nl1ay.public.blob.vercel-storage.com'

export function isOptimizablePhoto(src: string): boolean {
  return src.startsWith(`https://${PHOTO_HOST}/listings/`)
}
