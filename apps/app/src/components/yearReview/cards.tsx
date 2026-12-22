import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import {
  busiestMonth, countsReps, dayToLocalDate, displayVolume, displayWeight, favouriteWeekday, formatDate, formatNumber, i18n,
  timeOfDay, usualHour, useTranslation, volumeComparison, weightShort, type YearReview,
} from '@lyftr/shared'
import { AppText } from '../ui'
import { BodyHeatMap } from '../workouts/BodyHeatMap'
import { Shapes } from '../progress/Shapes'
import { ART } from '../progress/liftArt'
import { towerLayout } from '../progress/liftLayout'
import { Tower } from '../progress/Tower'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { useMotion } from '../../lib/useMotion'
import { DURATION, EASING } from '../../theme/motion'
import { useTheme } from '../../theme/useTheme'
import { SKY } from '../ui/objects/hues'
import { PEGS_H, pegShapes } from './pegs'
import type { CardKind } from './types'

export interface CardProps {
  review: YearReview
  name: string | null
  weightUnit: 'lbs' | 'kg'
  // The card on screen; the rest hold still (and out of sight) until their turn.
  active?: boolean
}

const big = (n: number) => formatNumber(n, { decimals: 0, grouped: true })
const hoursOf = (seconds: number) => {
  const h = seconds / 3600
  return i18n.t('yearReview.hoursValue', { value: formatNumber(h, { decimals: h < 10 ? 1 : 0, grouped: true }) })
}
const monthStart = (year: number, month: number) => new Date(year, month, 1, 12)

// "Mon" for a Monday, in the app language. 2024-01-01 was a Monday.
const weekdayName = (i: number) => formatDate(dayToLocalDate(`2024-01-0${i + 1}`), 'weekdayShort')

// A compact count for a tile: 1,284,500 lb reads as 1.28M.
function volumeText(lbs: number, unit: 'lbs' | 'kg') {
  const v = displayVolume(lbs, unit)
  const short = weightShort(unit)
  if (v >= 1_000_000) return `${formatNumber(v / 1_000_000, { decimals: 2 })}M ${short}`
  return `${big(v)} ${short}`
}

// The card's content fades in and rises 12px when its turn comes. Off-screen cards wait
// invisible so the swipe never shows a finished card that then restarts.
function Reveal({ active, children }: { active: boolean; children: ReactNode }) {
  const { reduced } = useMotion()
  const p = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (reduced) { p.value = 1; return }
    p.value = 0
    if (active) p.value = withTiming(1, { duration: DURATION.base, easing: EASING.enter })
  }, [active, reduced, p])
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 12 }] }))
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>
}

const COUNT_MS = 700

// Counts up from 0 while the card is shown. The final figure is always laid out (and is what
// a screen reader gets); the ticking copy sits over it, hidden from assistive tech.
function CountUp({ to, format, active, children }: { to: number; format: (n: number) => string; active: boolean; children: (text: string) => ReactNode }) {
  const { reduced } = useMotion()
  const [value, setValue] = useState(reduced ? to : 0)
  const [done, setDone] = useState(reduced)
  useEffect(() => {
    if (reduced) { setValue(to); setDone(true); return }
    setValue(0)
    setDone(false)
    if (!active) return
    const start = Date.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (Date.now() - start) / COUNT_MS)
      setValue(Math.round(to * (1 - (1 - p) ** 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
      else setDone(true)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, reduced, to])
  return (
    <View>
      <View style={{ opacity: done ? 1 : 0 }}>{children(format(to))}</View>
      {done ? null : (
        <View
          style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
          pointerEvents="none"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {children(format(value))}
        </View>
      )}
    </View>
  )
}

type Translate = (k: string, o: Record<string, unknown>) => string

// A count drawn big with its words beside it at a smaller size, so a long word ("entrenamientos")
// wraps whole instead of breaking mid-word at headline size.
function Headline({ to, label, active, format = big }: { to: number; label: string; active: boolean; format?: (n: number) => string }) {
  return (
    <CountUp to={to} format={format} active={active}>
      {(text) => (
        <AppText variant="numeric" className="mt-4 text-[64px] leading-[70px]">
          {text}
          {label ? <AppText variant="numeric" className="text-[26px] leading-[30px]">{` ${label}`}</AppText> : null}
        </AppText>
      )}
    </CountUp>
  )
}

// The leading count of a "{{value}} workouts" style phrase is drawn as the tile's number and
// the rest as its label, so one catalog line serves both.
export function splitValue(t: unknown, key: string, value: string, count?: number) {
  const mark = '\u0000'
  const text = (t as Translate)(key, { value: mark, ...(count === undefined ? {} : { count }) })
  return { value, label: text.replace(mark, '').trim() }
}
const headlineLabel = (t: unknown, key: string, count: number) => splitValue(t, key, '', count).label

const Heading = ({ children }: { children: string }) => <AppText variant="heading" headingLevel={2} className="mb-2 mt-6">{children}</AppText>

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

/** Pegs with a plate for each workout, and what each peg is under it. */
function PegRack({ counts, labels, label }: { counts: number[]; labels: string[]; label: string }) {
  const [width, setWidth] = useState(0)
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} className="mt-4">
      <View {...HIDDEN} style={{ height: PEGS_H }}>
        <Shapes shapes={pegShapes(counts, width)} />
      </View>
      <View {...HIDDEN} className="mt-1 flex-row">
        {labels.map((l, i) => <AppText key={i} variant="caption" maxFontSizeMultiplier={1.4} className="flex-1 text-center">{l}</AppText>)}
      </View>
    </View>
  )
}

const months = (year: number, style: 'monthShort' | 'monthLong') => Array.from({ length: 12 }, (_, i) => formatDate(monthStart(year, i), style))
const initials = (year: number) => months(year, 'monthShort').map((m) => Array.from(m)[0])

export function MonthRack({ review }: { review: YearReview }) {
  const { t } = useTranslation()
  const counts = (review.months ?? []).map((m) => m.workouts)
  const names = months(review.year, 'monthLong')
  return <PegRack counts={counts} labels={initials(review.year)} label={t('yearReview.hello.monthsAlt', { list: counts.map((n, i) => `${names[i]} ${big(n)}`).join(', ') })} />
}

/** Three figures side by side. */
function Trio({ items }: { items: { value: string; label: string }[] }) {
  return (
    <View className="mt-4 flex-row flex-wrap gap-y-3">
      {items.map((it) => (
        <View key={it.label} accessible className="min-w-[30%] flex-1">
          <AppText variant="numeric" className="text-[26px] leading-[30px]">{it.value}</AppText>
          <AppText variant="caption">{it.label}</AppText>
        </View>
      ))}
    </View>
  )
}

export function HelloCard({ review, name }: CardProps) {
  const { t } = useTranslation()
  return (
    <View>
      <AppText variant="display" className="mt-4 text-[96px] leading-[104px]" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1}>
        {String(review.year)}
      </AppText>
      <AppText variant="heading" headingLevel={2} className="text-[26px] leading-[31px]">
        {name ? t('yearReview.hello.greeting', { name }) : t('yearReview.hello.greetingNoName')}
      </AppText>
      <MonthRack review={review} />
      <AppText variant="body" color="secondary" className="mt-3">{t('yearReview.hello.plates', { count: review.workouts, value: big(review.workouts) })}</AppText>
    </View>
  )
}

export function HowOftenCard({ review, active = true }: CardProps) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const weeks = review.weeks ?? []
  const peak = Math.max(1, ...weeks)
  return (
    <View>
      <Headline to={review.workouts} label={headlineLabel(t, 'yearReview.howOften.workouts', review.workouts)} active={active} />
      <AppText variant="bodySemibold" className="mt-3">{t('yearReview.howOften.time', { value: hoursOf(review.duration_seconds) })}</AppText>
      <AppText variant="bodySemibold">{t('yearReview.howOften.streak', { count: review.best_week_streak })}</AppText>
      <Heading>{t('yearReview.howOften.weeksCaption')}</Heading>
      <View accessible accessibilityRole="image" accessibilityLabel={t('yearReview.howOften.weeksAlt', { active: review.active_weeks, total: weeks.length })}>
        <View {...HIDDEN} className="h-[104px] flex-row items-end gap-0.5">
          {weeks.map((n, i) => (
            <View key={i} className={`flex-1 rounded-sm ${n ? '' : 'bg-surface-border'}`} style={{ height: n ? 8 + (n / peak) * 96 : 4, backgroundColor: n ? accent : undefined }} />
          ))}
        </View>
      </View>
      <AppText variant="caption" className="mt-2">{t('yearReview.howOften.legend')}</AppText>
    </View>
  )
}

const TOWER_WIDTH = 320

// The year stacked as Progress stacks it: a plate for each week trained, January at the bottom, a
// colour for each quarter, wider the more workouts the week had.
export function TotalCard({ review, weightUnit, active = true }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const [width, setWidth] = useState(0)
  const reps = countsReps(review)
  const cmp = reps ? null : volumeComparison(review.volume_lbs)
  const weeks = review.weeks ?? []
  const trained = weeks.map((n, i) => ({ lbs: n, colour: Math.min(3, Math.floor((i * 4) / Math.max(1, weeks.length))) })).filter((w) => w.lbs > 0).reverse()
  const layout = towerLayout(trained, [], width || TOWER_WIDTH, 'y', isDark)
  return (
    <View>
      {reps ? (
        <Headline to={review.reps} label={headlineLabel(t, 'yearReview.total.reps', review.reps)} active={active} />
      ) : (
        <CountUp to={displayVolume(review.volume_lbs, weightUnit)} format={big} active={active}>
          {(text) => <AppText variant="numeric" className="mt-4 text-[48px] leading-[54px]">{`${text} ${weightShort(weightUnit)}`}</AppText>}
        </CountUp>
      )}
      {cmp ? (
        <AppText variant="body" color="secondary">{t('yearReview.total.compareLead', { object: t(`yearReview.total.compare.${cmp.key}`, { count: cmp.count }) })}</AppText>
      ) : null}
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('yearReview.total.weeksStacked', { count: trained.length })}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        className="mt-3"
      >
        <View {...HIDDEN}>
          {width > 0 ? <Tower layout={layout} width={width} picked={0} onPick={() => {}} fall={active} /> : null}
        </View>
      </View>
      <AppText variant="caption" className="mt-2">{t('yearReview.total.plateIs')}</AppText>
    </View>
  )
}

export function TopLiftsCard({ review }: CardProps) {
  const { t } = useTranslation()
  const muscles = review.muscles ?? []
  const totalSets = muscles.reduce((n, m) => n + m.sets, 0)
  return (
    <View>
      <Heading>{t('yearReview.top.label')}</Heading>
      {(review.top_exercises ?? []).slice(0, 3).map((e) => (
        <View key={e.exercise_id} accessible className="min-h-[56px] flex-row flex-wrap items-center justify-between gap-x-3 border-b border-surface-border py-2">
          <AppText variant="bodySemibold" className="min-w-0 shrink">{e.name}</AppText>
          <AppText variant="caption">{t('yearReview.top.workouts', { count: e.workouts, value: big(e.workouts) })}</AppText>
        </View>
      ))}
      {muscles.length > 0 ? (
        <>
          <Heading>{t('yearReview.top.muscles')}</Heading>
          <View className="items-center"><View style={{ width: 200 }}><BodyHeatMap muscles={muscles} /></View></View>
          <View className="mt-3 flex-row flex-wrap justify-center gap-x-4 gap-y-1">
            {muscles.slice(0, 4).map((m) => (
              <AppText key={m.muscle} variant="body">
                <AppText variant="bodySemibold">{muscleChipLabel(m.muscle)}</AppText>
                {` ${formatNumber((m.sets / Math.max(1, totalSets)) * 100, { decimals: 0 })}%`}
              </AppText>
            ))}
          </View>
        </>
      ) : null}
    </View>
  )
}

export function RecordsCard({ review, weightUnit, active = true }: CardProps) {
  const { t } = useTranslation()
  const unit = weightShort(weightUnit)
  const w = (lbs: number) => formatNumber(displayWeight(lbs, weightUnit), { grouped: true })
  const { count, top } = review.records ?? { count: 0, top: [] }
  const list = top ?? []
  const hero = list.reduce<(typeof list)[number] | undefined>((best, r) => (!best || r.gain_lbs > best.gain_lbs ? r : best), undefined)
  const rest = list.filter((r) => r !== hero).slice(0, 2)
  // A new best is the cream plate, wherever it is said.
  const plate = (size: number) => <Animated.Image source={ART.discBest} accessible={false} style={{ width: size, height: size }} />
  if (count === 0) {
    return (
      <View className="items-center gap-4 pt-10">
        {plate(120)}
        <AppText variant="subheading" className="text-center">{t('yearReview.records.none')}</AppText>
      </View>
    )
  }
  const row = (r: (typeof list)[number]) => (
    <View key={r.exercise_id} accessible className="min-h-[56px] flex-row flex-wrap items-center justify-between gap-x-3 border-b border-surface-border py-2">
      <View className="min-w-0 shrink">
        <AppText variant="bodySemibold">{r.name}</AppText>
        <AppText variant="caption">{`${w(r.before_lbs)} → ${w(r.best_lbs)} ${unit}`}</AppText>
      </View>
      <AppText variant="bodySemibold" color="brand">{`+${w(r.gain_lbs)} ${unit}`}</AppText>
    </View>
  )
  return (
    <View>
      <Headline to={count} label={headlineLabel(t, 'yearReview.records.count', count)} active={active} />
      <View className="items-center py-4">{plate(160)}</View>
      {hero ? (
        <>
          <Heading>{t('yearReview.records.biggest')}</Heading>
          {row(hero)}
          {rest.map(row)}
        </>
      ) : null}
    </View>
  )
}

export function RhythmCard({ review }: CardProps) {
  const { t } = useTranslation()
  const bucket = timeOfDay(review.hours ?? [])
  const days = review.weekdays ?? []
  const peakDay = favouriteWeekday(days)
  const peakMonth = busiestMonth(review.months ?? [])
  const peakHour = usualHour(review.hours ?? []) ?? 0
  return (
    <View>
      {bucket ? (
        <>
          <AppText variant="display" headingLevel={2} className="mt-4 text-[40px] leading-[45px]">{t(`yearReview.rhythm.${bucket}`)}</AppText>
          <AppText variant="body" color="secondary">{t('yearReview.rhythm.usual', { time: formatDate(new Date(2000, 0, 1, peakHour), 'time') })}</AppText>
        </>
      ) : null}
      {peakMonth !== null ? (
        <AppText variant="body" color="secondary">{t('yearReview.rhythm.busiest', { month: formatDate(monthStart(review.year, peakMonth), 'monthLong') })}</AppText>
      ) : null}
      <Heading>{t('yearReview.rhythm.byWeekday')}</Heading>
      <PegRack
        counts={days}
        labels={days.map((_, i) => weekdayName(i))}
        label={days.map((n, i) => `${weekdayName(i)} ${big(n)}`).join(', ')}
      />
      {peakDay !== null ? <AppText variant="bodySemibold" className="mt-3">{t('yearReview.rhythm.favourite', { day: formatDate(dayToLocalDate(`2024-01-0${peakDay + 1}`), 'weekdayLong') })}</AppText> : null}
    </View>
  )
}

/** The year in one look: what the picture to send says too. */
export function summaryOf(t: unknown, review: YearReview, weightUnit: 'lbs' | 'kg') {
  const fav = (review.top_exercises ?? [])[0]
  const records = review.records?.count ?? 0
  const trio = [
    splitValue(t, 'yearReview.summary.workouts', big(review.workouts), review.workouts),
    splitValue(t, 'yearReview.summary.records', big(records), records),
    splitValue(t, 'yearReview.summary.training', hoursOf(review.duration_seconds)),
  ]
  const moved = countsReps(review)
    ? (t as Translate)('yearReview.summary.reps', { count: review.reps, value: big(review.reps) })
    : (t as Translate)('yearReview.summary.lifted', { value: volumeText(review.volume_lbs, weightUnit) })
  const most = fav ? (t as Translate)('yearReview.summary.mostDone', { name: fav.name }) : ''
  return { trio, moved, most }
}

export function SummaryCard({ review, name, weightUnit }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const year = String(review.year)
  const { trio, moved, most } = summaryOf(t, review, weightUnit)
  return (
    <View className="mt-4 overflow-hidden rounded-[32px] border border-surface-border p-5">
      <LinearGradient colors={[SKY[isDark ? 'dark' : 'light'][0], SKY[isDark ? 'dark' : 'light'][1]]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <AppText variant="heading" headingLevel={2}>{name ? t('yearReview.summary.label', { name, year }) : year}</AppText>
      <MonthRack review={review} />
      <Trio items={trio} />
      <AppText variant="bodySemibold" className="mt-3 text-center">{moved}</AppText>
      {most ? <AppText variant="bodySemibold" className="text-center">{most}</AppText> : null}
      <AppText variant="subheading" className="mt-3">lyftr</AppText>
    </View>
  )
}

const CARDS: Record<CardKind, (p: CardProps) => React.JSX.Element> = {
  hello: HelloCard,
  howOften: HowOftenCard,
  total: TotalCard,
  top: TopLiftsCard,
  records: RecordsCard,
  rhythm: RhythmCard,
  summary: SummaryCard,
}

export function CardView({ kind, active = true, ...props }: CardProps & { kind: CardKind }) {
  const Card = CARDS[kind]
  return (
    <Reveal active={active}>
      <Card {...props} active={active} />
    </Reveal>
  )
}
