'use client'

// The "Bathroom: private / shared" choice a host must make when the listing is a
// single Room (see lib/local/listing-room-policy.ts). Shared by /host/new and the
// host edit form. The answer is stored as one amenity tag, so this reads and
// writes the form's amenities array directly.
import { useTranslations } from 'next-intl'
import { Bath, Users } from 'lucide-react'
import { roomBathroomOf, withRoomBathroom, type RoomBathroom } from '@/lib/local/listing-room-policy'

const BURGUNDY = '#5B0F16'
const INK = '#2A2220'
const MUTED = '#7A6F6B'

export default function RoomBathroomPicker({
  amenities,
  onChange,
  labelStyle,
}: {
  amenities: string[]
  onChange: (next: string[]) => void
  labelStyle?: React.CSSProperties
}) {
  const t = useTranslations('hostPage.create.roomBathroom')
  const current = roomBathroomOf(amenities)
  const options: { value: RoomBathroom; Icon: typeof Bath }[] = [
    { value: 'private', Icon: Bath },
    { value: 'shared', Icon: Users },
  ]
  return (
    <div style={{ marginBottom: 20 }}>
      <label style={labelStyle} id="room-bathroom-label">
        {t('label')}
        <span style={{ color: BURGUNDY }} aria-hidden> *</span>
      </label>
      <div role="radiogroup" aria-labelledby="room-bathroom-label" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {options.map(({ value, Icon }) => {
          const on = current === value
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(withRoomBathroom(amenities, value))}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 16px',
                borderRadius: 12,
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: 13.5,
                fontWeight: 600,
                border: `1px solid ${on ? BURGUNDY : 'rgba(42,34,32,0.16)'}`,
                background: on ? 'rgba(91,15,22,0.06)' : '#fff',
                color: on ? BURGUNDY : INK,
              }}
            >
              <Icon size={17} strokeWidth={1.8} color={on ? BURGUNDY : MUTED} />
              {t(value)}
            </button>
          )
        })}
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 12.5, color: MUTED }}>{t('hint')}</p>
    </div>
  )
}
