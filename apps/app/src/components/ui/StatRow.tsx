import { View, useWindowDimensions } from 'react-native'
import { AppText } from './Typography'
import { StatFailure } from './StatFailure'

export interface StatItem {
  /** Already formatted for the reader (formatNumber). */
  value: string
  label: string
  /** Small, after the figure ("min"). */
  unit?: string
  /** The figure could not be loaded: what a screen reader is told in its place. */
  failed?: string
}

// Below this width three 28px figures no longer fit their columns.
const NARROW = 360

// Two or three figures side by side between two hairlines, each over its name. Each column reads as
// one phrase ("214 Workouts"). A fourth would not fit a 320px screen, so the type stops at three.
export function StatRow({ items }: { items: readonly [StatItem] | readonly [StatItem, StatItem] | readonly [StatItem, StatItem, StatItem] }) {
  const { width } = useWindowDimensions()
  const size = width < NARROW ? 24 : 28
  return (
    <View className="flex-row border-y border-surface-border py-3">
      {items.map((s) =>
        s.failed ? (
          <View key={s.label} className="flex-1 items-center justify-between">
            <StatFailure label={s.failed} />
            <AppText variant="caption" className="text-center" numberOfLines={2}>{s.label}</AppText>
          </View>
        ) : (
          <View key={s.label} accessible accessibilityLabel={[s.value, s.unit, s.label].filter(Boolean).join(' ')} className="flex-1 items-center">
            <View className="max-w-full flex-row flex-wrap items-baseline justify-center gap-x-1">
              <AppText variant="numeric" style={{ fontSize: size, lineHeight: size + 5 }}>{s.value}</AppText>
              {s.unit ? <AppText variant="caption">{s.unit}</AppText> : null}
            </View>
            <AppText variant="caption" className="text-center" numberOfLines={2}>{s.label}</AppText>
          </View>
        ),
      )}
    </View>
  )
}
