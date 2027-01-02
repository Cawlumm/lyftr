import { useEffect, useState, type ReactNode } from 'react'
import { Image, useWindowDimensions, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import {
  busiestMonth, countsReps, dayToLocalDate, displayVolume, displayWeight, favouriteWeekday, formatDate, formatNumber, i18n, liftPictureOf,
  timeOfDay, usualHour, useTranslation, formatDay, shortExerciseName, volumeComparison, weightShort, type YearReview,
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
import { BRAND_IMAGES } from '../ui/brand'
import { PLANK } from '../dashboard/rackArt'
import { LiftThing, THING } from '../train/LiftThing'
import { useSettingsStore } from '../../lib/lyftr'
import { pegShapes } from './pegs'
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
function Headline({ to, label, active, format = big, stacked = false }: { to: number; label: string; active: boolean; format?: (n: number) => string; /** The label under the number, where something stands beside them. */ stacked?: boolean }) {
  return (
    <CountUp to={to} format={format} active={active}>
      {(text) => (stacked && label ? (
        <View accessible accessibilityLabel={`${text} ${label}`} className="mt-4">
          <AppText variant="numeric" className="text-[64px] leading-[70px]">{text}</AppText>
          <AppText variant="numeric" className="text-[26px] leading-[30px]">{label}</AppText>
        </View>
      ) : (
        <AppText variant="numeric" className="mt-4 text-[64px] leading-[70px]">
          {text}
          {label ? <AppText variant="numeric" className="text-[26px] leading-[30px]">{` ${label}`}</AppText> : null}
        </AppText>
      ))}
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

const Heading = ({ children }: { children: string }) => <AppText variant="heading" headingLevel={2} className="mb-1 mt-4">{children}</AppText>

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true }

// The one big thing of a page: the room the words leave, and never less than `min`. It is measured
// and the thing is laid over it, so what is drawn cannot change what was measured.
function Fill({ min, children }: { min: number; children: (width: number, height: number) => ReactNode }) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  return (
    <View
      className="mt-3 flex-1"
      style={{ minHeight: min }}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {size.width > 0 ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' }}>
          {children(size.width, size.height)}
        </View>
      ) : null}
    </View>
  )
}

// The blue shelf of Home's rack, which everything here stands on.
const Shelf = () => <LinearGradient colors={PLANK} style={{ height: 14, borderRadius: 7 }} />

const LABEL_H = 20

/** Tall pegs on their shelf with a plate for each workout, and what each peg is under it. */
function PegRack({ counts, labels, label, min = 150 }: { counts: number[]; labels: string[]; label: string; min?: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} className="flex-1">
      <Fill min={min}>
        {(width, height) => (
          <View {...HIDDEN} style={{ height: height - 14 - LABEL_H }}>
            <Shapes shapes={pegShapes(counts, width, height - 14 - LABEL_H)} />
          </View>
        )}
      </Fill>
      <View {...HIDDEN}>
        <Shelf />
        <View className="flex-row" style={{ minHeight: LABEL_H }}>
          {labels.map((l, i) => <AppText key={i} variant="caption" maxFontSizeMultiplier={1.4} numberOfLines={1} className="flex-1 text-center">{l}</AppText>)}
        </View>
      </View>
    </View>
  )
}

const months = (year: number, style: 'monthShort' | 'monthLong') => Array.from({ length: 12 }, (_, i) => formatDate(monthStart(year, i), style))
const initials = (year: number) => months(year, 'monthShort').map((m) => Array.from(m)[0])

function MonthRack({ review, min }: { review: YearReview; min?: number }) {
  const { t } = useTranslation()
  const counts = (review.months ?? []).map((m) => m.workouts)
  const names = months(review.year, 'monthLong')
  return <PegRack min={min} counts={counts} labels={initials(review.year)} label={t('yearReview.hello.monthsAlt', { list: counts.map((n, i) => `${names[i]} ${big(n)}`).join(', ') })} />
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
    <View className="flex-1">
      <AppText variant="display" className="mt-3 text-[104px] leading-[112px]" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1}>
        {String(review.year)}
      </AppText>
      <AppText variant="heading" headingLevel={2} className="text-[26px] leading-[31px]">
        {name ? t('yearReview.hello.greeting', { name }) : t('yearReview.hello.greetingNoName')}
      </AppText>
      <AppText variant="body" color="secondary" className="mt-1">{t('yearReview.hello.plates', { count: review.workouts, value: big(review.workouts) })}</AppText>
      <MonthRack review={review} />
    </View>
  )
}

export function HowOftenCard({ review, active = true }: CardProps) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const weeks = review.weeks ?? []
  const peak = Math.max(1, ...weeks)
  return (
    <View className="flex-1">
      <Headline to={review.workouts} label={headlineLabel(t, 'yearReview.howOften.workouts', review.workouts)} active={active} />
      <AppText variant="bodySemibold" className="mt-2">{t('yearReview.howOften.time', { value: hoursOf(review.duration_seconds) })}</AppText>
      <AppText variant="bodySemibold">{t('yearReview.howOften.streak', { count: review.best_week_streak })}</AppText>
      <Heading>{t('yearReview.howOften.weeksCaption')}</Heading>
      <AppText variant="caption">{t('yearReview.howOften.legend')}</AppText>
      <View className="flex-1" accessible accessibilityRole="image" accessibilityLabel={t('yearReview.howOften.weeksAlt', { active: review.active_weeks, total: weeks.length })}>
        <Fill min={130}>
          {(_, height) => (
            <View {...HIDDEN} className="flex-row items-end gap-0.5" style={{ height }}>
              {weeks.map((n, i) => (
                <View key={i} className={`flex-1 rounded-t-sm ${n ? '' : 'bg-surface-border'}`} style={{ height: n ? (n / peak) * height : 4, backgroundColor: n ? accent : undefined }} />
              ))}
            </View>
          )}
        </Fill>
        <Shelf />
      </View>
    </View>
  )
}

// The tower's own drawing is 300 wide with him beside it; a narrower or wider page draws all of it
// smaller or larger.
const TOWER_WIDE = 300
const MOST_SCALE = 1.3
// From one plate to the next: as far apart as they can be and still be a stack.
const MOST_STEP = 18
const TOTAL_SIZE = 56
// Android and iPhone shrink a long total to its line; the browser cuts it off, so it gets the size that fits (the type
// averages 0.6 of its size a character).
const totalSize = (text: string, width: number) => Math.min(TOTAL_SIZE, Math.floor(width / ([...text].length * 0.6)))
// The year stacked: a plate for each week trained, January at the bottom, a
// colour for each quarter, wider the more workouts the week had. As high as the page allows.
export function TotalCard({ review, weightUnit, active = true }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const reps = countsReps(review)
  const cmp = reps ? null : volumeComparison(review.volume_lbs)
  const weeks = review.weeks ?? []
  const window = useWindowDimensions()
  const total = displayVolume(review.volume_lbs, weightUnit)
  const size = totalSize(`${big(total)} ${weightShort(weightUnit)}`, window.width - 32)
  const trained = weeks.map((n, i) => ({ lbs: n, colour: Math.min(3, Math.floor((i * 4) / Math.max(1, weeks.length))) })).filter((w) => w.lbs > 0).reverse()
  return (
    <View className="flex-1">
      {reps ? (
        <Headline to={review.reps} label={headlineLabel(t, 'yearReview.total.reps', review.reps)} active={active} />
      ) : (
        <CountUp to={total} format={big} active={active}>
          {(text) => <AppText variant="numeric" className="mt-3" style={{ fontSize: size, lineHeight: size + 6 }} numberOfLines={1} adjustsFontSizeToFit>{`${text} ${weightShort(weightUnit)}`}</AppText>}
        </CountUp>
      )}
      {cmp ? (
        <AppText variant="body" color="secondary">{t('yearReview.total.compareLead', { object: t(`yearReview.total.compare.${cmp.key}`, { count: cmp.count }) })}</AppText>
      ) : null}
      <AppText variant="caption">{t('yearReview.total.plateIs')}</AppText>
      <View className="flex-1" accessible accessibilityRole="image" accessibilityLabel={t('yearReview.total.weeksStacked', { count: trained.length })}>
        <Fill min={210}>
          {(width, height) => {
            const scale = Math.min(MOST_SCALE, width / TOWER_WIDE)
            const step = Math.max(4, Math.min(MOST_STEP, (height / scale - 80) / Math.max(1, trained.length)))
            const layout = towerLayout(trained, width / scale, step)
            return (
              <View {...HIDDEN} style={{ height: layout.height * scale, marginBottom: 10 }}>
                <View style={{ width: width / scale, height: layout.height, transform: [{ scale }], transformOrigin: 'top left' }}>
                  <Tower layout={layout} width={width / scale} fall={active} />
                </View>
              </View>
            )
          }}
        </Fill>
      </View>
    </View>
  )
}

// What the two figures of the body take besides their own height.
const FIGURE_WORDS = 24

export function TopLiftsCard({ review }: CardProps) {
  const { t } = useTranslation()
  const muscles = review.muscles ?? []
  const totalSets = muscles.reduce((n, m) => n + m.sets, 0)
  return (
    <View className="flex-1">
      <Heading>{t('yearReview.top.label')}</Heading>
      {(review.top_exercises ?? []).slice(0, 3).map((e) => (
        <View key={e.exercise_id} accessible className="min-h-[48px] flex-row flex-wrap items-center justify-between gap-x-3 border-b border-surface-border py-1.5">
          <AppText variant="bodySemibold" className="min-w-0 shrink">{shortExerciseName(e.name)}</AppText>
          <AppText variant="caption">{t('yearReview.top.workouts', { count: e.workouts, value: big(e.workouts) })}</AppText>
        </View>
      ))}
      {muscles.length > 0 ? (
        <>
          <Heading>{t('yearReview.top.muscles')}</Heading>
          {/* The figure is as high as the two are wide, less the gap: the width is chosen by the height left. */}
          <Fill min={160}>
            {(width, height) => (
              <View className="items-center justify-center" style={{ height }}>
                <View style={{ width: Math.min(width, height - FIGURE_WORDS + 16) }}><BodyHeatMap muscles={muscles} /></View>
              </View>
            )}
          </Fill>
          <View className="mt-2 flex-row flex-wrap justify-center gap-x-4 gap-y-1">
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

const PLATE = ART.discBest

export function RecordsCard({ review, weightUnit, active = true }: CardProps) {
  const { t } = useTranslation()
  const settings = useSettingsStore((s) => s.settings)
  const unit = weightShort(weightUnit)
  const w = (lbs: number) => formatNumber(displayWeight(lbs, weightUnit), { grouped: true })
  const { count, top } = review.records ?? { count: 0, top: [] }
  const hero = (top ?? []).reduce<YearReview['records']['top'][number] | undefined>((best, r) => (!best || r.gain_lbs > best.gain_lbs ? r : best), undefined)
  // A server that sends no reps says the weight alone.
  const set = (lbs: number, reps?: number) => (reps ? `${w(lbs)} × ${big(reps)}` : `${w(lbs)} ${unit}`)
  // A new best is the cream plate, wherever it is said.
  const plate = (size: number) => <Image source={PLATE} accessible={false} alt="" style={{ width: size, height: size }} />
  const headline = <Headline to={count} label={headlineLabel(t, 'yearReview.records.count', count)} active={active} stacked={!!hero} />
  if (count === 0 || !hero) {
    return (
      <View className="flex-1">
        {count === 0 ? <AppText variant="heading" headingLevel={2} className="mt-4">{t('yearReview.records.none')}</AppText> : headline}
        <Fill min={180}>
          {(width, height) => (
            <View className="items-center justify-center" style={{ height }}>{plate(Math.min(width, height, 320))}</View>
          )}
        </Fill>
      </View>
    )
  }
  // A server too old to send the equipment says nothing about what to draw.
  const picture = hero.equipment ? liftPictureOf(hero) : null
  const was = set(hero.before_lbs, hero.before_reps)
  return (
    <View className="flex-1">
      <View className="flex-row items-center justify-between gap-3">
        <View className="min-w-0 flex-1">{headline}</View>
        {plate(112)}
      </View>
      <Heading>{t('yearReview.records.biggest')}</Heading>
      <AppText variant="subheading">{t('yearReview.records.more', { name: shortExerciseName(hero.name), amount: `${w(hero.gain_lbs)} ${unit}` })}</AppText>
      <Fill min={picture ? 90 : 0}>
        {(width, height) => {
          if (!picture) return null
          const k = Math.min(width / THING.w, height / THING.h, 3)
          return (
            <View className="items-center justify-center" style={{ height }}>
              <LiftThing picture={picture} lbs={hero.best_lbs} unit={weightUnit} settings={settings} heaviest={hero.best_lbs} scale={k} />
            </View>
          )
        }}
      </Fill>
      <AppText variant="numeric" className="text-center text-[56px] leading-[62px]">{set(hero.best_lbs, hero.best_reps)}</AppText>
      <AppText variant="body" color="secondary" className="text-center">
        {hero.best_day ? t('yearReview.records.wasOn', { day: formatDay(hero.best_day, 'monthDayLong'), set: was }) : t('yearReview.records.was', { set: was })}
      </AppText>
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
    <View className="flex-1">
      {bucket ? (
        <>
          <AppText variant="display" headingLevel={2} className="mt-4 text-[40px] leading-[48px]">{t(`yearReview.rhythm.${bucket}`)}</AppText>
          <AppText variant="body" color="secondary">{t('yearReview.rhythm.usual', { time: formatDate(new Date(2000, 0, 1, peakHour), 'time') })}</AppText>
        </>
      ) : null}
      {peakMonth !== null ? (
        <AppText variant="body" color="secondary">{t('yearReview.rhythm.busiest', { month: formatDate(monthStart(review.year, peakMonth), 'monthLong') })}</AppText>
      ) : null}
      {peakDay !== null ? <AppText variant="body" color="secondary">{t('yearReview.rhythm.favourite', { day: formatDate(dayToLocalDate(`2024-01-0${peakDay + 1}`), 'weekdayLong') })}</AppText> : null}
      <Heading>{t('yearReview.rhythm.byWeekday')}</Heading>
      <PegRack
        counts={days}
        labels={days.map((_, i) => weekdayName(i))}
        label={days.map((n, i) => `${weekdayName(i)} ${big(n)}`).join(', ')}
      />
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
  const most = fav ? (t as Translate)('yearReview.summary.mostDone', { name: shortExerciseName(fav.name) }) : ''
  return { trio, moved, most }
}

export function SummaryCard({ review, name, weightUnit }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const year = String(review.year)
  const { trio, moved, most } = summaryOf(t, review, weightUnit)
  return (
    <View className="mt-3 flex-1 overflow-hidden rounded-[32px] border border-surface-border p-4">
      <LinearGradient colors={[SKY[isDark ? 'dark' : 'light'][0], SKY[isDark ? 'dark' : 'light'][1]]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <AppText variant="heading" headingLevel={2} className="text-[26px] leading-[31px]">{name ? t('yearReview.summary.label', { name, year }) : year}</AppText>
      <MonthRack review={review} min={120} />
      <Trio items={trio} />
      <AppText variant="bodySemibold" className="mt-2 text-center">{moved}</AppText>
      {most ? <AppText variant="bodySemibold" className="text-center">{most}</AppText> : null}
      <View accessible accessibilityRole="image" accessibilityLabel={t('auth.welcome.logoLabel')} className="mt-2 flex-row items-center gap-1.5">
        <Image source={BRAND_IMAGES.logoMark} style={{ width: 26, height: 26 }} resizeMode="contain" />
        <Image source={isDark ? BRAND_IMAGES.wordmarkWhite : BRAND_IMAGES.wordmarkNavy} style={{ width: 59, height: 26 }} resizeMode="contain" />
      </View>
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
