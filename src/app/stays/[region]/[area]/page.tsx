import type { Metadata } from 'next'
import { AreaPage, areaMetadata } from '../../area-page'

type Props = { params: Promise<{ region: string; area: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { region, area } = await params
  return areaMetadata(region, area)
}

export default async function AreaStaysPage({ params }: Props) {
  const { region, area } = await params
  return <AreaPage regionSlug={region} areaSlug={area} />
}
