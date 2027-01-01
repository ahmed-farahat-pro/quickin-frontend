// Lets iOS open our links in the app instead of Safari. Apple fetches this exact path,
// refuses redirects (src/proxy.ts must not add a locale) and caches it for about a day.
import { appleAppSiteAssociation } from '@/lib/app-links-core'

export const dynamic = 'force-static'

export function GET() {
  return Response.json(appleAppSiteAssociation())
}
