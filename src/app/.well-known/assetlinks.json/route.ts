// Lets Android open our links in the app instead of the browser. The fingerprint is the
// one Google Play signs with: Play Console → Test and release → App integrity → App
// signing key certificate → SHA-256. Set it as ANDROID_APP_LINK_SHA256 (comma-separated
// for several) and redeploy. Until then this is an empty list and /l/<id> still opens
// the app through its intent: link.
import { assetLinks, parseFingerprints } from '@/lib/app-links-core'

export const dynamic = 'force-static'

export function GET() {
  return Response.json(assetLinks(parseFingerprints(process.env.ANDROID_APP_LINK_SHA256)))
}
