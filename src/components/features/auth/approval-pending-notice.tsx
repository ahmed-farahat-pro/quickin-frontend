// "Your account is awaiting approval" — shown to a new account until an admin
// accepts it. It can browse but not book, so this says so before the guest picks
// dates. There is nothing for them to do, hence no action.
//
// No 'use client': like IdentityRejectedNotice, it renders on the server-rendered
// /account page and inside the client reserve panel alike.
import { useTranslations } from 'next-intl'

export function ApprovalPendingNotice({ style }: { style?: React.CSSProperties }) {
  const t = useTranslations('signupIdentity')
  return (
    <div
      role="status"
      style={{
        background: '#F3ECE2',
        border: '1px solid rgba(42,34,32,0.12)',
        borderRadius: 16,
        padding: '14px 16px',
        ...style,
      }}
    >
      <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#2A2220' }}>{t('pending.title')}</p>
      <p style={{ margin: '6px 0 0', fontSize: 13, color: '#6B6055', lineHeight: 1.55 }}>{t('pending.body')}</p>
    </div>
  )
}
