// Metadata wrapper for the (client-component) signup page.
// `export const metadata` is only allowed in server files, so the page itself
// stays a client component and this thin server layout carries the SEO tags.
import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations('signupLocal'), getLocale()])
  return pageMetadata({
    path: '/signup',
    locale,
    title: t('meta.title'),
    description: t('meta.description'),
    socialTitle: t('meta.ogTitle'),
  })
}

export default function SignupLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
