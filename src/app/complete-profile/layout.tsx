// Metadata wrapper for the (client-component) "Complete your profile" page.
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('profileCompletion')
  return {
    title: t('title'),
    alternates: { canonical: '/complete-profile' },
    robots: { index: false, follow: false },
  }
}

export default function CompleteProfileLayout({ children }: { children: React.ReactNode }) {
  return children
}
