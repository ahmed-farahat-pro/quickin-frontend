import type { Metadata } from 'next'
import { AreaPage, areaMetadata } from '../area-page'

type Props = { params: Promise<{ region: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return areaMetadata((await params).region)
}

export default async function RegionStaysPage({ params }: Props) {
  return <AreaPage regionSlug={(await params).region} />
}
