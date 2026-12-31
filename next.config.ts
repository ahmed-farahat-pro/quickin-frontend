import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin'
import { PHOTO_HOST } from './src/lib/photo-host'

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')

const nextConfig: NextConfig = {
  // App Store / Google Play account-deletion URL. The app uses next-intl WITHOUT
  // URL-path locales (no /[locale] routing), so the deletion page lives at
  // /account/delete and we rewrite the locale-prefixed form (e.g.
  // /en/account/delete) onto it, preserving the requested URL.
  async rewrites() {
    // Everything under /api is served by quickin-backend. This app has no API routes
    // of its own any more — it is the UI, and the backend owns the data.
    //
    // A rewrite rather than pointing the browser at the backend's origin directly:
    // the browser keeps talking to this origin, so the qk_token and qk_staff cookies
    // are sent as first-party on every call. Cross-origin would mean CORS, SameSite
    // and third-party-cookie problems for nothing.
    const backend = (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000')
      .replace(/\/+$/, '')
    return [
      { source: '/:locale(en|ar|fr|es)/account/delete', destination: '/account/delete' },
      { source: '/api/:path*', destination: `${backend}/api/:path*` },
    ]
  },
  images: {
    // Vercel bills per resized variant, so keep the set small: thumbnails and cards
    // (256, 384), then phone, tablet and desktop. Blob photos never change under the
    // same URL, so a variant is kept for the 31-day maximum.
    imageSizes: [256, 384],
    deviceSizes: [640, 828, 1200, 1920],
    minimumCacheTTL: 2678400,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: PHOTO_HOST,
        pathname: '/listings/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'dummy.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'placehold.co',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'via.placeholder.com',
        pathname: '/**',
      },
    ],
  },
};

export default withNextIntl(nextConfig);
