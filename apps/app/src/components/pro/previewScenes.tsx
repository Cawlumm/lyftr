// What is on the plain phone of the preview: one scene for each part of Pro, with made-up numbers.
// What moves, moves on the UI thread, by opacity and transform.
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { formatNumber, useTranslation, weightShort } from '@lyftr/shared'
import { AppText } from '../ui'
import { Icon } from '../ui/Icon'
import { Check } from '../ui/icons'
import type { TextVariant } from '../ui/Typography'
import { BodySide } from '../figures/ExerciseFigure'
import { useSettingsStore } from '../../lib/lyftr'
import { EASING } from '../../theme/motion'
import { PRO_MOTION } from '../../theme/lyftrMotion'
import { CARD, INK, YELLOW } from './colors'
import { MORE, SCENES, type Named } from './scenes'
import type { More } from './parts'
import { usePlayed } from './usePlayed'

const { leadMs, readMs, countMs, leaveAtMs, leaveMs, changeMs, slideMs, staggerMs, drawMs } = PRO_MOTION.preview

export interface SceneProps { width: number; height: number; /** It is up, and the page is seen. */ on: boolean }

// One text gives way to the next; one that stays the same stands still.
function Changing({ k, from, to, variant, className, color, end }: { k: SharedValue<number>; from: string; to: string; variant: TextVariant; className: string; color: string; end?: boolean }) {
  const before = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - 2 * k.value) }))
  const after = useAnimatedStyle(() => ({ opacity: Math.max(0, 2 * k.value - 1) }))
  const text = (say: string) => <AppText role="none" variant={variant} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1} className={className} style={{ color }}>{say}</AppText>
  const place = [styles.line, end ? null : { left: 0 }]
  if (from === to) return <View style={place}>{text(from)}</View>
  return (
    <>
      <Animated.View style={[place, before]}>{text(from)}</Animated.View>
      <Animated.View style={[place, after]}>{text(to)}</Animated.View>
    </>
  )
}
const styles = StyleSheet.create({ line: { position: 'absolute', top: 0, bottom: 0, right: 0, justifyContent: 'center' } })

// The number itself goes down, one minute after the other; the word beside it stands still.
function Minutes({ k, from, to }: { k: SharedValue<number>; from: number; to: number }) {
  const { t } = useTranslation()
  const roll = useAnimatedStyle(() => ({ transform: [{ translateY: -LINE * (from - to) * k.value }] }), [from, to])
  const [before, after] = t('fit.minutesShort', { count: from }).split(String(from))
  const text = (say: string) => <AppText key={say} role="none" variant="heading" maxFontSizeMultiplier={1} className="text-right text-[19px] leading-[25px]" style={{ color: CARD.minutes }}>{say}</AppText>
  return (
    <View className="absolute right-0 flex-row overflow-hidden" style={{ height: LINE, top: 1.5 }}>
      {before ? text(before) : null}
      <Animated.View style={roll}>{Array.from({ length: from - to + 1 }, (_, i) => text(String(from - i)))}</Animated.View>
      {after ? text(after) : null}
    </View>
  )
}
const LINE = 25

/** What stands over the exercises, and each of them. Only whole ones are shown. */
const WEEK_HEAD = 76
const WEEK_ROW = 38
const wholeRows = (height: number, head: number, row: number) => Math.max(1, Math.floor((height - head) / row))

export function WeekScene({ on, width, height }: SceneProps) {
  const { t, i18n } = useTranslation()
  const count = usePlayed(on, readMs, countMs, EASING.standard)
  const k = usePlayed(on, readMs, changeMs)
  const gone = usePlayed(on, leaveAtMs, leaveMs, EASING.exit)
  const leaves = useAnimatedStyle(() => ({ opacity: 1 - gone.value, transform: [{ translateX: 90 * gone.value }] }))
  const say = (name: Named) => (i18n.language.startsWith('es') ? name.es : name.en)
  const [plan, time] = SCENES
  // One size for all the names, by the longest.
  const long = plan.rows.some((r) => say(r!.name).length > 25)
  const line = !long ? 'text-[14px] leading-[19px]' : width < 270 ? 'text-[12px] leading-[17px]' : 'text-[13px] leading-[18px]'
  const sets = (n: number) => t('common.count.sets', { count: n })
  return (
    <View className="px-3.5 pt-5">
      <View className="h-[28px] justify-center">
        <Title>{t('pro.preview.day')}</Title>
        <Minutes k={count} from={plan.minutes} to={time.minutes} />
      </View>
      <View className="mb-1.5 h-[22px]">
        <Changing k={k} from={t('pro.preview.asPlanned')} to={t('pro.preview.left', { name: say(time.left!) })} variant="body" className="text-[13px] leading-[18px]" color={CARD.quiet} />
      </View>
      {plan.rows.slice(0, wholeRows(height, WEEK_HEAD, WEEK_ROW)).map((row, i) => {
        const then = time.rows[i]
        return (
          <Animated.View key={row!.name.en} style={[{ height: WEEK_ROW, borderColor: CARD.line, borderTopWidth: 1, flexDirection: 'row' }, then ? null : leaves]}>
            <View className="min-w-0 flex-1">
              <Changing k={k} from={say(row!.name)} to={say((then ?? row!).name)} variant="subheading" className={line} color={INK} />
            </View>
            <View className="w-[54px]">
              <Changing k={k} end from={sets(row!.sets)} to={sets((then ?? row!).sets)} variant="subheading" className={line} color={CARD.quiet} />
            </View>
          </Animated.View>
        )
      })}
    </View>
  )
}

const Title = ({ children }: { children: string }) => <AppText role="none" variant="heading" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1} className="shrink text-[19px] leading-[25px]" style={{ color: INK }}>{children}</AppText>

const useUnit = () => useSettingsStore((s) => s.settings.weight_unit)
const useSay = () => {
  const { i18n } = useTranslation()
  return (name: Named) => (i18n.language.startsWith('es') ? name.es : name.en)
}
const Small = ({ children, color = CARD.quiet, className = '' }: { children: string; color?: string; className?: string }) => (
  <AppText role="none" variant="body" numberOfLines={1} maxFontSizeMultiplier={1} className={`text-[13px] leading-[18px] ${className}`} style={{ color }}>{children}</AppText>
)
const Strong = ({ children, color = INK }: { children: string; color?: string }) => (
  <AppText role="none" variant="subheading" numberOfLines={1} maxFontSizeMultiplier={1} className="text-[14px] leading-[19px]" style={{ color }}>{children}</AppText>
)

/** In from below, as what is new. */
function Arrives({ k, children }: { k: SharedValue<number>; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ opacity: k.value, transform: [{ translateY: 18 * (1 - k.value) }] }))
  return <Animated.View style={style}>{children}</Animated.View>
}

// Round numbers in each unit, as somebody who lifts in it has them.
const BENCH_PRESS = { lbs: [135, 140], kg: [60, 62.5] } as const
const SQUAT = { lbs: 45, kg: 20 } as const

/** Every set of last time done, and so the next weight. */
export function WeightsScene({ on, height }: SceneProps) {
  const { t } = useTranslation()
  const say = useSay()
  const unit = useUnit()
  const arrives = usePlayed(on, leadMs, slideMs, EASING.enter)
  const [now, next] = BENCH_PRESS[unit]
  const weight = (n: number) => `${formatNumber(n)} ${weightShort(unit)}`
  // On a short phone the suggestion counts, not each of the sets.
  const sets = height < 150 ? 0 : height < 190 ? 1 : height < 225 ? 2 : 3
  return (
    <View className="gap-2 px-3.5 pt-4">
      <Title>{say(SCENES[0].rows[0]!.name)}</Title>
      <View className="gap-1">
        {Array.from({ length: sets }, (_, i) => (
          <View key={i} className="h-[30px] flex-row items-center justify-between rounded-[10px] px-3" style={{ backgroundColor: CARD.chip }}>
            <Strong>{`8 × ${weight(now)}`}</Strong>
            <Icon icon={Check} size={16} color={INK} strokeWidth={3.2} />
          </View>
        ))}
      </View>
      <Arrives k={arrives}>
        <View className="h-[46px] flex-row items-center justify-between gap-2 rounded-[12px] px-3" style={{ backgroundColor: CARD.fresh }}>
          <Strong>{t('pro.preview.next')}</Strong>
          <AppText role="none" variant="heading" numberOfLines={1} maxFontSizeMultiplier={1} className="text-[19px] leading-[25px]" style={{ color: CARD.minutes }}>{weight(next)}</AppText>
        </View>
      </Arrives>
    </View>
  )
}

/** A year of a lift, from 0 (the lightest) to 1. */
const YEAR = [0.04, 0.13, 0.08, 0.27, 0.32, 0.5, 0.48, 0.7, 0.8, 1]
const CHART_TOP = 53
const CHART_SAYS = 18
const DOT = 18

export function ChartScene({ on, width, height }: SceneProps) {
  const { t } = useTranslation()
  const say = useSay()
  const unit = useUnit()
  const drawn = usePlayed(on, leadMs / 2, drawMs, EASING.standard)
  const arrived = usePlayed(on, leadMs / 2 + drawMs, slideMs, EASING.enter)
  const wide = width - 2 * 16
  // On a short phone the line has the room of the words under the name.
  const says = height >= 150
  const tall = Math.max(30, Math.min(140, height - CHART_TOP - (says ? CHART_SAYS : 0) - 22))
  const at = YEAR.map((y, i) => [(i / (YEAR.length - 1)) * (wide - DOT) + 2, DOT / 2 + (1 - y) * (tall - DOT)] as const)
  const [endX, endY] = at[at.length - 1]
  // The line is there from the start, under a cover that goes off it to the right.
  const cover = useAnimatedStyle(() => ({ transform: [{ translateX: wide * drawn.value }] }), [wide])
  const dot = useAnimatedStyle(() => ({ opacity: arrived.value, transform: [{ scale: 0.5 + 0.5 * arrived.value }] }))
  return (
    <View className="px-4 pt-4">
      <View className="flex-row items-center justify-between gap-2">
        <Title>{say(SQUAT_NAME)}</Title>
        <AppText role="none" variant="heading" numberOfLines={1} maxFontSizeMultiplier={1} className="shrink-0 text-[19px] leading-[25px]" style={{ color: CARD.minutes }}>{`+${formatNumber(SQUAT[unit])} ${weightShort(unit)}`}</AppText>
      </View>
      {says ? <Small>{t('pro.preview.year')}</Small> : null}
      <View className="mt-3 overflow-hidden" style={{ height: tall, width: wide }}>
        <Svg width={wide} height={tall}>
          <Path d={`M${at.map(([x, y]) => `${x} ${y}`).join('L')}`} stroke={CARD.chart} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#ffffff' }, cover]} />
        <Animated.View style={[{ position: 'absolute', left: endX - DOT / 2, top: endY - DOT / 2, width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 3, borderColor: INK, backgroundColor: YELLOW }, dot]} />
      </View>
    </View>
  )
}
const SQUAT_NAME: Named = { en: 'Barbell Squat', es: 'Sentadilla' }

/** Sets in a month, the most first: the colour goes by them. */
const MUSCLES = [['quadriceps', 42, 3], ['chest', 36, 2], ['shoulders', 24, 1], ['biceps', 18, 0]] as const
const WORKED = { main: MUSCLES.map(([m]) => m), also: [], step: Object.fromEntries(MUSCLES.map(([m, , step]) => [m, step])) }

export function MusclesScene({ on, height }: SceneProps) {
  const { t } = useTranslation()
  const first = usePlayed(on, leadMs / 2, slideMs, EASING.enter)
  const second = usePlayed(on, leadMs / 2 + staggerMs / 2, slideMs, EASING.enter)
  const third = usePlayed(on, leadMs / 2 + staggerMs, slideMs, EASING.enter)
  const fourth = usePlayed(on, leadMs / 2 + staggerMs * 1.5, slideMs, EASING.enter)
  const plays = [first, second, third, fourth]
  return (
    <View className="flex-row gap-2 px-4 pt-4">
      {/* The sheet cuts it off at the knees, as it does the phone. */}
      <BodySide side="front" height={Math.max(150, height + 10)} worked={WORKED} />
      <View className="min-w-0 flex-1">
        <Title>{t('pro.preview.month')}</Title>
        {MUSCLES.slice(0, wholeRows(height, 44, 42)).map(([muscle, sets], i) => (
          <Arrives key={muscle} k={plays[i]}>
            <View className="h-[42px] justify-center border-t" style={{ borderColor: CARD.line }}>
              <Strong>{t(`pro.preview.muscle.${muscle}`)}</Strong>
              <Small>{t('common.count.sets', { count: sets })}</Small>
            </View>
          </Arrives>
        ))}
      </View>
    </View>
  )
}

const HELD = 3
const ROW = 40
const HEAD = 47
const GAP = 5

// Three are there, then a fourth and a fifth. Where the phone is too short for five, the list goes up.
export function MoreScene({ on, height, what }: SceneProps & { what: More }) {
  const { t } = useTranslation()
  const say = useSay()
  const fourth = usePlayed(on, leadMs, slideMs, EASING.enter)
  const fifth = usePlayed(on, leadMs + staggerMs, slideMs, EASING.enter)
  const rows = MORE[what]
  const fit = wholeRows(height + GAP, HEAD, ROW)
  // How far up the list has to be for the fourth to be the last one seen, and then for the fifth.
  const [first, second] = [Math.max(0, HELD + 1 - fit) * ROW, Math.max(0, rows.length - fit) * ROW]
  const list = useAnimatedStyle(() => ({ transform: [{ translateY: -first * fourth.value - (second - first) * fifth.value }] }), [first, second])
  return (
    <View className="flex-1">
      <View className="justify-center px-3.5 pt-2" style={{ height: HEAD }}><Title>{t(`pro.preview.more.${what}`)}</Title></View>
      <View className="overflow-hidden px-2.5" style={{ height: fit * ROW }}>
        <Animated.View style={list}>
          {rows.map(([name, count], i) => (
            <Entry key={name.en} k={i === HELD ? fourth : i > HELD ? fifth : null} name={say(name)}
              count={what === 'programs' ? t('common.count.exercises', { count }) : what === 'exercises' ? t('common.count.sets', { count }) : `${count} kcal`} />
          ))}
        </Animated.View>
      </View>
    </View>
  )
}

function Entry({ k, name, count }: { k: SharedValue<number> | null; name: string; count: string }) {
  const row = (
    <View style={{ height: ROW, paddingBottom: GAP }}>
      <View className="flex-1 flex-row items-center justify-between gap-2 rounded-[12px] px-3" style={{ backgroundColor: k ? CARD.fresh : CARD.chip }}>
        <View className="shrink"><Strong>{name}</Strong></View>
        <Small>{count}</Small>
      </View>
    </View>
  )
  return k ? <Arrives k={k}>{row}</Arrives> : row
}
