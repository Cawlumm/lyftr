// The dots from one plate to the next: coloured behind him, pale ahead. On a walk they light one
// after the other.
import { View } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { HIDDEN } from '../ui/hidden'
import { LILAC, VIOLET } from './colors'
import { trail, type Point } from './trailPath'
import { through, type Span } from './walk'

const SIZE = 7

interface Props {
  from: Point
  to: Point
  behind: boolean
  /** On a walk: when its dots light. */
  span?: Span
  t: SharedValue<number>
  isDark: boolean
}

export function Trail({ from, to, behind, span, t, isDark }: Props) {
  const dots = trail(from, to)
  const lit = isDark ? LILAC : VIOLET
  const pale = isDark ? '#3b5268' : '#9fb3c8'
  return (
    <View pointerEvents="none" {...HIDDEN}>
      {dots.map((p, i) => (
        <View key={i} style={{ position: 'absolute', left: p.x - SIZE / 2, top: p.y - SIZE / 2, width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: behind && !span ? lit : pale }}>
          {span ? <Light n={i} of={dots.length} span={span} t={t} color={lit} /> : null}
        </View>
      ))}
    </View>
  )
}

function Light({ n, of, span, t, color }: { n: number; of: number; span: Span; t: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => {
    const on = Math.max(0, Math.min(1, through(t.value, span) * of - n))
    return { opacity: on, transform: [{ scale: 1 + 0.5 * Math.sin(Math.PI * on) }] }
  }, [span[0], span[1], n, of])
  return <Animated.View style={[{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: color }, style]} />
}
