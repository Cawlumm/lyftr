import { useLocalSearchParams } from 'expo-router'
import { recapYearFor, todayStr } from '@lyftr/shared'
import { YearReviewScreen } from '../src/components/yearReview/YearReviewScreen'

const asYear = (raw: string | string[] | undefined): number | null => {
  const n = Number(Array.isArray(raw) ? raw[0] : raw)
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null
}

export default function YearReviewRoute() {
  const { year } = useLocalSearchParams<{ year?: string }>()
  return <YearReviewScreen year={asYear(year) ?? recapYearFor(todayStr()).year} />
}
