import { View, useWindowDimensions } from 'react-native'
import { AppText } from './Typography'

export interface StatItem {
  /** Already formatted for the reader (formatNumber). */
  value: string
  label: string
}

// Up to three value-over-label columns with a hairline between them. Each column reads as one
// phrase ("214 Workouts"). A fourth would not fit a 320px card, so the type stops at three.
// Below this width three 30px figures no longer fit their columns.
const NARROW = 360

export function StatRow({ items }: { items: readonly [StatItem] | readonly [StatItem, StatItem] | readonly [StatItem, StatItem, StatItem] }) {
  const { width } = useWindowDimensions()
  const size = width < NARROW ? 24 : 30
  return (
    <View className="flex-row">
      {items.map((s, i) => (
        <View
          key={s.label}
          accessible
          accessibilityLabel={`${s.value} ${s.label}`}
          className={`flex-1 ${i > 0 ? 'border-l border-surface-border pl-3' : ''}`}
        >
          <AppText variant="numeric" style={{ fontSize: size, lineHeight: size + 4 }} numberOfLines={1} adjustsFontSizeToFit>{s.value}</AppText>
          <AppText variant="label" color="secondary" className="mt-1" style={{ letterSpacing: 0.6 }} numberOfLines={1}>{s.label}</AppText>
        </View>
      ))}
    </View>
  )
}
