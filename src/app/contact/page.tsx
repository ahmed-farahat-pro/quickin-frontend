import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo'
import {
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandTiktok,
  IconBrandWhatsapp,
  IconDeviceMobile,
  IconMail,
  IconMapPin,
  IconPhone,
} from '@tabler/icons-react'
import {
  CONTACT_ADDRESS,
  CONTACT_EMAIL,
  CONTACT_EMAIL_HREF,
  CONTACT_MAP,
  CONTACT_PHONES,
  WHATSAPP_NUMBERS,
  whatsappHref,
} from '@/lib/contact'
import { SOCIAL_LINKS, type SocialPlatform } from '@/lib/social'
import { ContactForm } from './contact-form'

// Public Contact Us page. The explore footer, the mobile menu and the Profile
// screens on iOS and Android have always linked to /contact, but the route did
// not exist. The copy is bilingual in place (English | Egyptian Arabic), the
// same text whichever locale prefix the visitor arrived on.

const C = { burgundy: '#5B0F16', cream: '#F6F1E6', tan: '#EFE6D8', ink: '#2A2220', muted: '#6B6055' }
const FONT = '"DM Sans", ui-sans-serif, system-ui, -apple-system, sans-serif'

// The same text whichever locale prefix it is opened under, so English is canonical.
export const metadata: Metadata = pageMetadata({
  path: '/contact',
  locale: 'en',
  available: ['en'],
  title: 'Contact Us | تواصل معانا',
  description: 'Have a question? Reach Quick In by email, phone, WhatsApp or social media, or send us a message.',
})

function Label({ en, ar }: { en: string; ar: string }) {
  return (
    <div style={{ fontSize: 12.5, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 }}>
      {en} <span style={{ opacity: 0.5 }}>|</span> <span dir="rtl" style={{ textTransform: 'none', letterSpacing: 0 }}>{ar}</span>
    </div>
  )
}

const link: React.CSSProperties = { color: C.burgundy, fontWeight: 600, textDecoration: 'none', wordBreak: 'break-all' }

const SOCIAL_ICONS: Record<SocialPlatform, typeof IconBrandInstagram> = {
  instagram: IconBrandInstagram,
  tiktok: IconBrandTiktok,
  facebook: IconBrandFacebook,
}

const PHONE_KINDS = {
  landline: { Icon: IconPhone, en: 'Landline', ar: 'أرضي' },
  mobile: { Icon: IconDeviceMobile, en: 'Mobile', ar: 'موبايل' },
} as const

/** One tappable contact line: a burgundy icon chip, the value, and an optional muted note. */
function Row({
  href,
  icon,
  children,
  note,
  external,
}: {
  href: string
  icon: React.ReactNode
  children: React.ReactNode
  note?: React.ReactNode
  external?: boolean
}) {
  return (
    <a
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      style={{ display: 'flex', alignItems: 'center', gap: 12, textDecoration: 'none' }}
    >
      <span
        style={{
          width: 36,
          height: 36,
          flexShrink: 0,
          borderRadius: 10,
          background: '#fff',
          color: C.burgundy,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </span>
      <span style={{ minWidth: 0 }}>
        <span style={{ ...link, display: 'block' }}>{children}</span>
        {note && <span style={{ display: 'block', fontSize: 12.5, color: C.muted, marginTop: 1 }}>{note}</span>}
      </span>
    </a>
  )
}

const iconProps = { size: 20, stroke: 1.8 } as const

// Only the new line gets its own row here: the other WhatsApp number is the
// mobile line already listed just above it.
const WHATSAPP_ONLY = WHATSAPP_NUMBERS.filter((w) => !CONTACT_PHONES.some((p) => p.href.endsWith(w.e164)))

export default function ContactPage() {
  return (
    <main style={{ minHeight: '100vh', background: C.cream, color: C.ink, fontFamily: FONT, padding: '40px 20px 64px' }}>
      <article
        style={{
          width: '100%',
          maxWidth: 680,
          margin: '0 auto',
          background: '#fff',
          borderRadius: 24,
          border: '1px solid rgba(42,34,32,0.07)',
          boxShadow: '0 12px 40px rgba(42,34,32,0.10)',
          padding: '40px 30px 44px',
        }}
      >
        <a href="/" aria-label="Quick In home">
          <img src="/logo.png" alt="Quick In" style={{ height: 44, display: 'block', margin: '0 auto 20px' }} />
        </a>
        <h1 style={{ fontSize: 26, textAlign: 'center', margin: '0 0 8px' }}>
          Contact Us <span style={{ color: C.muted, fontWeight: 400 }}>|</span> <span dir="rtl">تواصل معانا</span>
        </h1>
        <p style={{ fontSize: 16, fontWeight: 600, textAlign: 'center', color: C.burgundy, margin: '0 0 10px' }}>
          We&rsquo;re here to help! <span style={{ opacity: 0.5 }}>|</span> <span dir="rtl">إحنا هنا علشان نساعدك!</span>
        </p>
        <p style={{ fontSize: 14.5, lineHeight: 1.7, textAlign: 'center', color: C.muted, margin: 0 }}>
          Have a question? We&rsquo;d love to hear from you.
          <br />
          <span dir="rtl">عندك سؤال أو محتاج مساعدة؟ إحنا معاك!</span>
        </p>

        <section style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 18, margin: '0 0 14px', color: C.burgundy }}>
            Contact Information <span style={{ opacity: 0.5 }}>|</span> <span dir="rtl">بيانات التواصل</span>
          </h2>
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ background: C.cream, borderRadius: 16, padding: '14px 16px' }}>
              <Label en="Email" ar="البريد الإلكتروني" />
              <Row href={CONTACT_EMAIL_HREF} icon={<IconMail {...iconProps} />}>{CONTACT_EMAIL}</Row>
            </div>
            <div style={{ background: C.cream, borderRadius: 16, padding: '14px 16px' }}>
              <Label en="Phone Number" ar="رقم الموبايل" />
              <div style={{ display: 'grid', gap: 12 }}>
                {CONTACT_PHONES.map((p) => {
                  const { Icon, en, ar } = PHONE_KINDS[p.kind]
                  return (
                    <Row key={p.href} href={p.href} icon={<Icon {...iconProps} />} note={<>{en} · <span dir="rtl">{ar}</span></>}>
                      <span dir="ltr">{p.display}</span>
                    </Row>
                  )
                })}
                {WHATSAPP_ONLY.map((w) => (
                  <Row
                    key={w.e164}
                    href={whatsappHref(w.e164)}
                    external
                    icon={<IconBrandWhatsapp {...iconProps} />}
                    note={<>WhatsApp · <span dir="rtl">واتساب</span></>}
                  >
                    <span dir="ltr">{w.display}</span>
                  </Row>
                ))}
              </div>
            </div>
            <div style={{ background: C.cream, borderRadius: 16, padding: '14px 16px' }}>
              <Label en="Address" ar="العنوان" />
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <span
                  style={{
                    width: 36,
                    height: 36,
                    flexShrink: 0,
                    borderRadius: 10,
                    background: '#fff',
                    color: C.burgundy,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <IconMapPin {...iconProps} />
                </span>
                <address style={{ fontStyle: 'normal', fontSize: 14.5, lineHeight: 1.6, minWidth: 0 }}>
                  <span dir="ltr" style={{ display: 'block', fontWeight: 600 }}>{CONTACT_ADDRESS.en}</span>
                  <span dir="rtl" style={{ display: 'block', color: C.muted, marginTop: 4 }}>{CONTACT_ADDRESS.ar}</span>
                </address>
              </div>
              <iframe
                src={CONTACT_MAP.embedUrl}
                title="Quick In on Google Maps"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                style={{ display: 'block', width: '100%', height: 260, border: 0, borderRadius: 12, marginTop: 14, background: C.tan }}
              />
              <a
                href={CONTACT_MAP.placeUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 12,
                  padding: '10px 16px',
                  borderRadius: 999,
                  background: C.burgundy,
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                <IconMapPin size={18} stroke={1.8} />
                Open in Google Maps <span style={{ opacity: 0.6 }}>|</span> <span dir="rtl">افتح على خرائط جوجل</span>
              </a>
            </div>
            <div style={{ background: C.cream, borderRadius: 16, padding: '14px 16px' }}>
              <Label en="Social Media" ar="السوشيال ميديا" />
              <div style={{ display: 'grid', gap: 12 }}>
                {SOCIAL_LINKS.map((s) => {
                  const Icon = SOCIAL_ICONS[s.platform]
                  return (
                    <Row key={s.platform} href={s.url} external icon={<Icon {...iconProps} />} note={s.handle}>
                      {s.label}
                    </Row>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <section style={{ marginTop: 32 }}>
          <h2 style={{ fontSize: 18, margin: '0 0 14px', color: C.burgundy }}>
            Send Us a Message <span style={{ opacity: 0.5 }}>|</span> <span dir="rtl">ابعتلنا رسالتك</span>
          </h2>
          <ContactForm />
        </section>

        <p style={{ marginTop: 36, textAlign: 'center', fontSize: 14, color: C.muted }}>
          <strong style={{ color: C.burgundy }}>Quick In</strong> — Find it. Book it. Live it.
        </p>
      </article>
    </main>
  )
}
