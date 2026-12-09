import { Platform, View } from 'react-native'
import { palette } from '@lyftr/shared'
import { AppText } from './Typography'
import { useTheme } from '../../theme/useTheme'

export interface MonthBar {
  /** YYYY-MM. */
  month: string
  amount: number
}

interface Props {
  months: readonly MonthBar[]
  /** The whole chart in one sentence for a screen reader ("214 workouts from March 2024 to November 2026"). */
  label: string
  height?: number
}

// A year's tick needs room for four digits; a shorter run of bars goes unlabelled, except the
// first, which always names its year so the strip never starts unlabelled.
const MIN_BARS_FOR_YEAR = 4

const HIDDEN =
  Platform.OS === 'web'
    ? { 'aria-hidden': true }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }

// Counts per month as thin bars in one hue (brand-600 on light, brand-400 on dark: both clear
// 3:1 against the card), the year printed under the run of bars it covers, no gridlines. A month
// with nothing keeps a 2px stub so a gap in the history reads as a gap, not as a missing bar.
// Plain Views: no SVG, so it scales with the card and needs no measuring. The chart is one image
// to a screen reader, named by `label`.
export function MonthBars({ months, label, height = 52 }: Props) {
  const { isDark } = useTheme()
  const peak = Math.max(1, ...months.map((m) => m.amount))
  const runs: { year: string; count: number }[] = []
  for (const m of months) {
    const year = m.month.slice(0, 4)
    if (runs[runs.length - 1]?.year === year) runs[runs.length - 1].count++
    else runs.push({ year, count: 1 })
  }
  const fill = isDark ? palette.brand[400] : palette.brand[600]
  const gap = months.length > 36 ? 1 : 2
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
      <View {...HIDDEN} className="flex-row items-end" style={{ height, gap }}>
        {months.map((m) => (
          <View
            key={m.month}
            className="flex-1 rounded-t-sm"
            style={{ height: Math.max(2, Math.round((m.amount / peak) * height)), backgroundColor: fill }}
          />
        ))}
      </View>
      <View {...HIDDEN} className="mt-1 flex-row" style={{ gap }}>
        {runs.map((r, i) => (
          <View key={r.year} style={{ flexGrow: r.count, flexBasis: 0 }}>
            {i === 0 || r.count >= MIN_BARS_FOR_YEAR ? (
              <AppText variant="caption" color="muted" className="text-[11px]" numberOfLines={1}>{r.year}</AppText>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  )
}
