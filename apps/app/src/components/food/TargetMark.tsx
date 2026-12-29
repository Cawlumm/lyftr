import { View } from 'react-native'
import Svg, { Line } from 'react-native-svg'
import { AppText } from '../ui'
import { useTheme } from '../../theme/useTheme'
import { whole } from './words'

/** The dashes the day's target is drawn with, over the width given. */
export function TargetLine({ width }: { width: number | `${number}%` }) {
  const { colors } = useTheme()
  return (
    <Svg width={width} height={2}>
      <Line x1="0" y1="1" x2="100%" y2="1" stroke={colors.txPrimary} strokeWidth={1.5} strokeDasharray="4 4" />
    </Svg>
  )
}

/** What the dashes stand for. The page's first line says it to a screen reader. */
export function TargetMark({ kcal }: { kcal: number }) {
  return (
    <View className="flex-row items-center gap-1.5" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <TargetLine width={20} />
      <AppText variant="caption" color="secondary" style={{ fontVariant: ['tabular-nums'] }}>{whole(kcal)}</AppText>
    </View>
  )
}
