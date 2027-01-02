// The climb in small: where the tries put him, his plate lit and him jumping on it.
import { Image, useWindowDimensions, View } from 'react-native'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'
import { HIDDEN } from '../ui/hidden'
import { useTheme } from '../../theme/useTheme'
import { Hop, SHORT_PAGE } from './Ask'
import { ACROSS } from './Climb'
import { GREY_PLATE, plateColor } from './climbArt'
import { GoalArt, PLATE_SHAPE } from './GoalArt'
import { stepsOf } from './words'

const WIDTH = 280
const PLATE = 72

export function MiniClimb({ goal, step }: { goal: Goal; step: number }) {
  const { isDark } = useTheme()
  const of = stepsOf(goal)
  const short = useWindowDimensions().height < SHORT_PAGE
  const HIM = short ? 80 : 112
  const GAP = short ? 22 : 34
  const plateH = PLATE * PLATE_SHAPE
  // Room above his plate for him, before the next one.
  const rise = (n: number) => (n - 1) * GAP + (n > step ? HIM - GAP : 0)
  const height = rise(of) + plateH + (step === of ? HIM : 0)
  const x = (n: number) => ACROSS[(n - 1) % ACROSS.length] * (WIDTH - PLATE)
  return (
    <View className="items-center gap-2" {...HIDDEN}>
      {short ? null : <GoalArt goal={goal} />}
      <View style={{ width: WIDTH, height }}>
        {Array.from({ length: of }, (_, i) => of - i).map((n) => (
          <Image key={n} source={n <= step ? plateColor(n) : GREY_PLATE} resizeMode="contain"
            style={{ position: 'absolute', left: x(n), bottom: rise(n), width: PLATE, height: plateH, opacity: n <= step ? 1 : isDark ? 0.55 : 0.9 }} />
        ))}
        <View style={{ position: 'absolute', left: x(step) + PLATE / 2 - HIM / 2, bottom: rise(step) + plateH / 2 - HIM * 0.06 }}>
          <Hop pose="mascotJump" size={HIM} hop={1} />
        </View>
      </View>
    </View>
  )
}
