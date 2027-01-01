// The thing at the top of a climb: the bar to pull up to, or the gold plate marked 10. Drawn once
// here for the climb and for the choice of goal.
import { Image, View, type ImageSourcePropType } from 'react-native'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'
import { AppText } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { useTheme } from '../../theme/useTheme'
import { tones } from './colors'

const GOLD_PLATE: ImageSourcePropType = require('../../../assets/goals/plate-gold.webp')
export const PLATE_SHAPE = 232 / 528

/** `mark`: what is stamped on it, the number the goal is about. */
export function GoalPlate({ width = 132, mark = '10' }: { width?: number; mark?: '1' | '10' }) {
  return (
    <View className="items-center" style={{ width, height: width * PLATE_SHAPE }} {...HIDDEN}>
      <Image source={GOLD_PLATE} resizeMode="contain" style={{ width, height: width * PLATE_SHAPE }} />
      <View className="absolute left-0 right-0 items-center" style={{ top: width * 0.19 }}>
        <AppText variant="display" role="none" maxFontSizeMultiplier={1} style={{ color: '#3b2600', fontSize: Math.max(10, width / 6), lineHeight: Math.max(12, width / 5) }}>{mark}</AppText>
      </View>
    </View>
  )
}

/** Fills the width given; `height` is how long the posts are. */
/** `small`: at the end of a flat climb, too narrow for the full posts. */
export function GoalBar({ height = 92, small }: { height?: number; small?: boolean }) {
  const post = small ? { width: 4, side: 3 } : { width: 12, side: 12 }
  const { isDark } = useTheme()
  const c = tones(isDark)
  return (
    <View className="w-full" style={{ height: height + 8 }} {...HIDDEN}>
      <View className="absolute rounded-full" style={{ left: post.side, width: post.width, top: 8, height, backgroundColor: c.goalPost }} />
      <View className="absolute rounded-full" style={{ right: post.side, width: post.width, top: 8, height, backgroundColor: c.goalPost }} />
      <View className="absolute left-0 right-0 top-0 rounded-full" style={{ height: small ? 8 : 14, backgroundColor: c.goalBar, borderBottomWidth: small ? 2 : 3, borderBottomColor: c.edge }} />
    </View>
  )
}

export function GoalArt({ goal }: { goal: Goal }) {
  return goal === 'pullup' ? <View style={{ width: 132 }}><GoalBar height={52} /></View> : <GoalPlate />
}
