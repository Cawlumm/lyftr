import { useEffect, useRef, useState } from 'react'
import { Text, View, type ImageSourcePropType } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { daysBetween, displayWeight, formatDay, formatNumber, todayStr, useTranslation, type TrendPoint } from '@lyftr/shared'
import { useMotion } from '../../lib/useMotion'
import { MASCOT_WALK } from '../../theme/lyftrMotion'
import { useTheme } from '../../theme/useTheme'
import { MASCOT_FIGURE } from '../ui/brand'
import { WALK_FRAMES } from '../ui/brand/walkFrames'
import { HIDDEN } from '../ui/hidden'
import { HILL } from './hillColors'

const HEIGHT = 168
const MASCOT = 78
// Room at the right for the mascot to stand at today.
const END = 46
// He stands on the line at today as the picture he rests in does: where its feet are and end.
const REST = MASCOT_FIGURE.mascotWalk3
const WALK_MS = MASCOT_WALK.steps.length * MASCOT_WALK.stepMs

/** Which picture of the walk is up `ms` after he set off; from the end on he stands. */
export function walkFrame(ms: number): number {
  'worklet'
  return ms >= WALK_MS ? MASCOT_WALK.rest : MASCOT_WALK.steps[Math.floor(ms / MASCOT_WALK.stepMs)]
}

function Step({ index, source, clock, onLoad }: { index: number; source: ImageSourcePropType; clock: SharedValue<number>; onLoad: (index: number) => void }) {
  const style = useAnimatedStyle(() => ({ opacity: walkFrame(clock.value) === index ? 1 : 0 }))
  return <Animated.Image testID={`walk-frame-${index}`} source={source} onLoadEnd={() => onLoad(index)} fadeDuration={0} resizeMode="contain" style={[{ position: 'absolute', left: 0, top: 0, width: MASCOT, height: MASCOT }, style]} />
}

// The last steps up to today, along the ground, once. `path` is how far above or below today the
// ground is at even distances on the way. With less motion he is simply there.
function Walker({ left, top, back, path }: { left: number; top: number; back: number; path: readonly number[] }) {
  const { reduced } = useMotion()
  const clock = useSharedValue(reduced ? WALK_MS : 0)
  const loaded = useRef(new Set<number>())
  const [ready, setReady] = useState(false)
  const onLoad = (index: number) => {
    loaded.current.add(index)
    if (loaded.current.size === WALK_FRAMES.length) setReady(true)
  }
  useEffect(() => {
    if (reduced) clock.value = WALK_MS
    // He sets off when every picture is in, so no step is a blank.
    else if (ready) clock.value = withTiming(WALK_MS, { duration: WALK_MS, easing: Easing.linear })
  }, [reduced, ready, clock])
  const moving = useAnimatedStyle(() => {
    const p = Math.min(1, clock.value / WALK_MS)
    const at = p * (path.length - 1)
    const i = Math.min(path.length - 2, Math.floor(at))
    return { transform: [{ translateX: -back * (1 - p) }, { translateY: path[i] + (path[i + 1] - path[i]) * (at - i) }] }
  })
  return (
    <Animated.View testID="weight-walker" pointerEvents="none" style={[{ position: 'absolute', left, top, width: MASCOT, height: MASCOT }, moving]} {...HIDDEN}>
      {WALK_FRAMES.map((source, i) => <Step key={i} index={i} source={source} clock={clock} onLoad={onLoad} />)}
    </Animated.View>
  )
}

// A smooth line through the points: each point bends it, the midpoints carry it.
const smooth = (points: [number, number][]) => points.reduce((d, [x, y], i) => {
  if (!i) return `M${x} ${y}`
  const [px, py] = points[i - 1]
  const mid = (px + x) / 2
  return `${d}C${mid} ${py} ${mid} ${y} ${x} ${y}`
}, '')

// The average of seven days as the ground the mascot has walked, the single days as dots in it.
export function WeightHill({ points, unit }: { points: readonly TrendPoint[]; unit: string }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const [width, setWidth] = useState(0)
  const look = HILL[isDark ? 'dark' : 'light']
  const first = points[0]
  const last = points[points.length - 1]
  const shown = (lbs: number) => formatNumber(displayWeight(lbs, unit), { fixed: true })

  const averages = points.map((p) => displayWeight(p.average, unit))
  const low = Math.min(...averages) - 1.1
  const high = Math.max(...averages) + 0.5
  const span = Math.max(1, daysBetween(first.day, last.day))
  const x = (day: string) => Math.round((daysBetween(first.day, day) / span) * (width - END))
  const y = (v: number) => Math.round(44 + ((high - v) * (HEIGHT - 80)) / (high - low))
  const top = points.map((p, i): [number, number] => [x(p.day), y(averages[i])])
  const [endX, endY] = top[top.length - 1]
  const ground = `${smooth(top)}L${width} ${endY}`
  // The ridge behind, only for depth.
  const ridge = `${smooth(top.map(([px, py], i): [number, number] => [px, py - 15 - 9 * Math.sin(i / 3.1)]))}L${width} ${endY - 22}`
  const back = Math.min(MASCOT_WALK.back, endX)
  // The ground between two days, straight enough at his size.
  const groundAt = (at: number) => {
    const i = top.findIndex(([px]) => px >= at)
    if (i <= 0) return top[Math.max(0, i)][1]
    const [ax, ay] = top[i - 1]
    const [bx, by] = top[i]
    return ay + (by - ay) * ((at - ax) / (bx - ax))
  }
  const path = Array.from({ length: 9 }, (_, i) => groundAt(endX - back * (1 - i / 8)) - endY)
  const end = last.day === todayStr()
    ? t('weight.page.todayMark', { weight: shown(last.average) })
    : t('weight.page.dayMark', { day: formatDay(last.day, 'monthDay'), weight: shown(last.average) })

  return (
    <View
      testID="weight-hill"
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('weight.page.chartLabel', { from: shown(first.average), start: formatDay(first.day, 'monthDayLong'), to: shown(last.average), end: formatDay(last.day, 'monthDayLong') })}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: HEIGHT }}
    >
      {width > 0 ? (
        <>
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <LinearGradient id="hill-front" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={look.front[0]} />
                <Stop offset="1" stopColor={look.front[1]} />
              </LinearGradient>
              <LinearGradient id="hill-back" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={look.back[0]} />
                <Stop offset="1" stopColor={look.back[1]} />
              </LinearGradient>
            </Defs>
            <Path d={`${ridge}V${HEIGHT}H0Z`} fill="url(#hill-back)" />
            <Path d={`${ground}V${HEIGHT}H0Z`} fill="url(#hill-front)" />
            <Path d={ground} fill="none" stroke={look.edge} strokeWidth={2.5} opacity={0.8} />
            {points.map((p, i) => (
              // Under the line by how far the day was above or below its week.
              <Circle key={p.day} cx={top[i][0]} cy={Math.min(HEIGHT - 34, Math.max(top[i][1] + 5, top[i][1] + 15 - (displayWeight(p.lbs, unit) - averages[i]) * 9))} r={2.8} fill="#FFFFFF" opacity={0.65} />
            ))}
          </Svg>
          {/* Above the highest the ground and its ridge get under it, not only where they start. */}
          <Text maxFontSizeMultiplier={1.5} className="absolute font-display text-[18px] text-tx-primary" style={{ left: 20, top: Math.max(0, Math.min(...top.filter(([px]) => px <= 80).map(([, py]) => py)) - 44) }}>{shown(first.average)}</Text>
          <Text maxFontSizeMultiplier={1.5} className="absolute bottom-[10px] left-5 font-sans-semibold text-[14px] text-white">{formatDay(first.day, 'monthDayLong')}</Text>
          <Text maxFontSizeMultiplier={1.5} className="absolute bottom-[10px] right-4 font-sans-semibold text-[14px] text-white">{end}</Text>
          <Walker left={endX + 4 - MASCOT * REST.feetCenter} top={endY + 5 - MASCOT * REST.bottom} back={back} path={path} />
        </>
      ) : null}
    </View>
  )
}
