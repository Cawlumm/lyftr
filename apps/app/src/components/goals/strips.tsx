// The climb laid flat: the same plates, dots and gold 10, on Home, in Train and on an exercise's page.
import { useState, type ReactNode } from 'react'
import { Image, Pressable, View } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'
import { AppText, IconButton, interactive, linkProps } from '../ui'
import { HIDDEN } from '../ui/hidden'
import { Icon } from '../ui/Icon'
import { ChevronRight, X } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { GREY_PLATE, plateColor } from './climbArt'
import { tones, VIOLET } from './colors'
import { GoalBar, GoalPlate, PLATE_SHAPE } from './GoalArt'
import { Trail } from './Trail'
import { stepsOf } from './words'

const PLATE_MOST = 30
const TOP = 36
const RISE = 3
/** Room for the words over the plate that is theirs. */
const BUBBLE = 26

/** All the plates to the goal. `on`: the one they stand on, 0 before any; past the last, all are done. */
export function FlatClimb({ goal, on, bubble }: { goal: Goal; on: number; bubble?: string }) {
  const { isDark } = useTheme()
  const c = tones(isDark)
  const t = useSharedValue(0)
  const [width, setWidth] = useState(310)
  const of = stepsOf(goal)
  const slot = (width - TOP) / of
  const plate = Math.min(PLATE_MOST, slot - 10)
  const h = plate * PLATE_SHAPE
  const height = BUBBLE + RISE * of + h + 4
  const left = (n: number) => (n - 1) * slot
  const middle = (n: number) => height - (n - 1) * RISE - h / 2 - 2
  return (
    <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width || 310)} {...HIDDEN}>
      {Array.from({ length: of }, (_, i) => i + 1).map((n) => (
        <Trail key={`t${n}`} behind={n < on} t={t} isDark={isDark}
          from={{ x: left(n) + plate + 2, y: middle(n) }} to={{ x: n === of ? width - TOP - 2 : left(n + 1) - 2, y: middle(n + 1) }} />
      ))}
      {Array.from({ length: of }, (_, i) => i + 1).map((n) => (
        <Image key={n} source={n <= on ? plateColor(n) : GREY_PLATE} resizeMode="contain"
          style={{ position: 'absolute', left: left(n), top: middle(n) - h / 2, width: plate, height: h }} />
      ))}
      <View style={{ position: 'absolute', right: 0, top: middle(of + 1) - (TOP * PLATE_SHAPE) / 2 }}>
        {goal === 'pullup' ? <View style={{ width: TOP }}><GoalBar height={16} small /></View> : <GoalPlate width={TOP} />}
      </View>
      {bubble && on >= 1 && on <= of ? (
        <View style={{ position: 'absolute', left: Math.max(0, Math.min(width - 160, left(on) + plate / 2 - 80)), top: 4, width: 160 }} className="items-center">
          <View className="rounded-full px-2" style={{ backgroundColor: c.card }}>
            <AppText variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} className="text-[11px] leading-[18px] font-sans-bold" style={{ color: isDark ? c.pickInk : VIOLET }}>{bubble}</AppText>
          </View>
        </View>
      ) : null}
    </View>
  )
}

/** Three plates, for the low rows: `on` of them in colour. */
export function FewPlates({ on }: { on: number }) {
  return (
    <View className="w-14" style={{ height: 34 }} {...HIDDEN}>
      {[1, 2, 3].map((n) => (
        <Image key={n} source={n <= on ? plateColor(n) : GREY_PLATE} resizeMode="contain"
          style={{ position: 'absolute', left: (n - 1) * 14, bottom: (n - 1) * 8, width: 28, height: 28 * PLATE_SHAPE }} />
      ))}
    </View>
  )
}

interface CardProps {
  testID: string
  title: string
  sub?: string
  /** Said after the words: what the picture shows. */
  says?: string
  href: string
  onOpen: () => void
  /** At the left of the words, with a chevron at their right: a low row. */
  lead?: ReactNode
  /** Under the words: the climb. */
  children?: ReactNode
  close?: { label: string; onPress: () => void }
}

export function EntryCard({ testID, title, sub, says, href, onOpen, lead, children, close }: CardProps) {
  const { colors, isDark } = useTheme()
  return (
    <View className="mt-3">
      <Pressable testID={testID} {...linkProps(href, onOpen)} accessibilityLabel={[title, sub, says].filter(Boolean).join('. ')}
        className={`min-h-[68px] justify-center rounded-3xl px-4 py-3 active:opacity-70 ${interactive('hover:opacity-85')}`}
        style={{ backgroundColor: tones(isDark).figure }}>
        <View className="flex-row items-center gap-3">
          {lead}
          <View className={`min-w-0 flex-1 ${close ? 'pr-9' : ''}`}>
            <AppText variant="subheading">{title}</AppText>
            {sub ? <AppText variant="caption" color="secondary">{sub}</AppText> : null}
          </View>
          {lead ? <Icon icon={ChevronRight} size={20} color={colors.txSecondary} /> : null}
        </View>
        {children}
      </Pressable>
      {close ? (
        <View className="absolute right-1 top-1">
          <IconButton icon={X} label={close.label} onPress={close.onPress} variant="ghost" size="md" />
        </View>
      ) : null}
    </View>
  )
}
