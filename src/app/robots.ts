import { MetadataRoute } from 'next'
import { getBaseUrl } from '@/lib/utils'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getBaseUrl()

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      // Private pages are NOT listed: they carry noindex, and a crawler has to be
      // allowed to open a page to see that.
      disallow: ['/ops/', '/api/'],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
