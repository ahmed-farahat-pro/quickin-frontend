// The "this is a private room, not the whole place" callout a guest sees on a
// Room listing (lib/local/listing-room-policy.ts): on the listing page, in the
// booking review dialog and on My reservations. Hook-free so server and client
// components can both render it; callers pass already-translated text.
import { DoorOpen } from 'lucide-react'

export default function RoomNotice({
  text,
  detail,
  style,
}: {
  text: string
  detail?: string | null
  style?: React.CSSProperties
}) {
  return (
    <div
      role="note"
      style={{
        display: 'flex',
        gap: 10,
        alignItems: 'flex-start',
        padding: '12px 14px',
        borderRadius: 14,
        background: 'rgba(91,15,22,0.06)',
        border: '1px solid rgba(91,15,22,0.16)',
        color: '#2A2220',
        fontSize: 14,
        lineHeight: 1.45,
        ...style,
      }}
    >
      <DoorOpen size={18} strokeWidth={1.8} color="#5B0F16" style={{ flex: '0 0 auto', marginTop: 1 }} />
      <div>
        <div style={{ fontWeight: 600 }}>{text}</div>
        {detail && <div style={{ color: '#6B6055', marginTop: 2 }}>{detail}</div>}
      </div>
    </div>
  )
}
