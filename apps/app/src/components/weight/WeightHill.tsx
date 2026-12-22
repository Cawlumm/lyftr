import { useState } from 'react'
import { Image, Text, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { daysBetween, displayWeight, formatDay, formatNumber, todayStr, useTranslation, type TrendPoint } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { HILL } from './hillColors'

const HEIGHT = 168
const MASCOT = 78
// Room at the right for the mascot to stand at today.
const END = 46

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
          <Image source={require('../../../assets/brand/mascot-buddy.webp')} style={{ position: 'absolute', width: MASCOT, height: MASCOT, left: endX - 34, top: endY - 69 }} />
        </>
      ) : null}
    </View>
  )
}
