import { useEffect, useState, type ReactNode } from 'react'
import { View, useWindowDimensions } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import {
  busiestMonth, countsReps, dayToLocalDate, displayVolume, displayWeight, favouriteWeekday, formatDate, formatNumber, i18n,
  palette, semanticInk, timeOfDay, usualHour, useTranslation, volumeComparison, weightShort, type YearReview,
} from '@lyftr/shared'
import { AppText, Card, Icon } from '../ui'
import { ArrowRight, CalendarDays, Dumbbell, Moon, Award, Sparkles, Sun, Sunrise, Sunset, Trophy, Weight, type LucideIcon } from '../ui/icons'
import { BodyHeatMap } from '../workouts/BodyHeatMap'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { useMotion } from '../../lib/useMotion'
import { DURATION, EASING } from '../../theme/motion'
import { useTheme } from '../../theme/useTheme'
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

function Eyebrow({ children }: { children: string }) {
  return <AppText variant="label" color="muted" headingLevel={2}>{children}</AppText>
}

function useTint() {
  const { isDark } = useTheme()
  return isDark ? palette.brand[300] : palette.brand[700]
}

// One tinted tile per card, so the seven read as different cards at a glance.
function CardHeader({ icon, label }: { icon: LucideIcon; label: string }) {
  const tint = useTint()
  return (
    <View className="flex-row items-center gap-3">
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-brand-500/15">
        <Icon icon={icon} size={22} color={tint} />
      </View>
      <View className="flex-1"><Eyebrow>{label}</Eyebrow></View>
    </View>
  )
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

function Stat({ text }: { text: string }) {
  return (
    <View className="flex-1 justify-center rounded-2xl border border-surface-border p-3">
      <AppText variant="bodySemibold">{text}</AppText>
    </View>
  )
}

function Chip({ text }: { text: string }) {
  return (
    <View className="rounded-full bg-brand-500/10 px-3 py-1.5">
      <AppText variant="caption" className="font-sans-semibold">{text}</AppText>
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
        <AppText variant="numeric" color="brand" className="text-[48px] leading-[54px]">
          {text}
          {label ? <AppText variant="numeric" color="brand" className="text-[26px] leading-[30px]">{` ${label}`}</AppText> : null}
        </AppText>
      )}
    </CountUp>
  )
}

// The leading count of a "{{value}} workouts" style phrase is drawn as the tile's number and
// the rest as its label, so one catalog line serves both.
function splitValue(t: (k: string, o: Record<string, unknown>) => string, key: string, value: string, count?: number) {
  const mark = '\u0000'
  const text = t(key, { value: mark, ...(count === undefined ? {} : { count }) })
  return { value, label: text.replace(mark, '').trim() }
}
const headlineLabel = (t: unknown, key: string, count: number) => splitValue(t as Translate, key, '', count).label

export function HelloCard({ review, name, weightUnit }: CardProps) {
  const { t } = useTranslation()
  const tr = t as unknown as Translate
  const tint = useTint()
  const year = String(review.year)
  const chips = [
    t('yearReview.summary.workouts', { count: review.workouts, value: big(review.workouts) }),
    countsReps(review)
      ? t('yearReview.summary.reps', { count: review.reps, value: big(review.reps) })
      : tr('yearReview.summary.lifted', { value: volumeText(review.volume_lbs, weightUnit) }),
    t('yearReview.summary.records', { count: review.records?.count ?? 0, value: big(review.records?.count ?? 0) }),
  ]
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={Sparkles} label={t('yearReview.hello.label')} />
      <View className="flex-1 justify-center gap-3">
        <AppText
          variant="display"
          color="brand"
          className="text-[88px] leading-[96px]"
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1}
        >
          {year}
        </AppText>
        <AppText variant="display" headingLevel={2} className="text-[30px] leading-[36px]">
          {name ? t('yearReview.hello.greeting', { name }) : t('yearReview.hello.greetingNoName')}
        </AppText>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {chips.map((c) => <Chip key={c} text={c} />)}
        </View>
      </View>
      <View className="flex-row items-center gap-2">
        <AppText variant="body" color="muted" className="shrink">{t('yearReview.hello.begin')}</AppText>
        <Icon icon={ArrowRight} size={18} color={tint} />
      </View>
    </View>
  )
}

const WEEK_COLUMNS = 9
const WEEK_RAMP = {
  light: [palette.brand[100], palette.brand[300], palette.brand[600], palette.brand[800]],
  dark: [palette.brand[800], palette.brand[600], palette.brand[400], palette.brand[200]],
} as const

function WeekGrid({ weeks }: { weeks: number[] }) {
  const { isDark } = useTheme()
  const ramp = WEEK_RAMP[isDark ? 'dark' : 'light']
  const peak = Math.max(1, ...weeks)
  const rows: (number | null)[][] = []
  for (let i = 0; i < weeks.length; i += WEEK_COLUMNS) {
    const row: (number | null)[] = weeks.slice(i, i + WEEK_COLUMNS)
    while (row.length < WEEK_COLUMNS) row.push(null)
    rows.push(row)
  }
  return (
    <View className="gap-1.5" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {rows.map((row, r) => (
        <View key={r} className="flex-row gap-1.5">
          {row.map((n, c) => (
            <View
              key={c}
              className={`aspect-square flex-1 rounded-md ${n === 0 ? 'bg-surface-muted' : ''}`}
              style={n ? { backgroundColor: ramp[Math.min(ramp.length - 1, Math.ceil((n / peak) * ramp.length) - 1)] } : undefined}
            />
          ))}
        </View>
      ))}
    </View>
  )
}

export function HowOftenCard({ review, active = true }: CardProps) {
  const { t } = useTranslation()
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={CalendarDays} label={t('yearReview.howOften.label')} />
      <Headline to={review.workouts} label={headlineLabel(t, 'yearReview.howOften.workouts', review.workouts)} active={active} />
      <View className="flex-row gap-2.5">
        <Stat text={t('yearReview.howOften.time', { value: hoursOf(review.duration_seconds) })} />
        <Stat text={t('yearReview.howOften.streak', { count: review.best_week_streak })} />
      </View>
      <View className="flex-1 justify-center gap-3">
        <AppText variant="subheading" color="muted">{t('yearReview.howOften.weeksCaption')}</AppText>
        <View accessible accessibilityRole="image" accessibilityLabel={t('yearReview.howOften.weeksAlt', { active: review.active_weeks, total: (review.weeks ?? []).length })}>
          <WeekGrid weeks={review.weeks ?? []} />
        </View>
      </View>
      <AppText variant="caption" color="muted">{t('yearReview.howOften.legend')}</AppText>
    </View>
  )
}

// Twelve bars that take whatever height the card has left.
function MonthBars({ year, values, caption, alt }: { year: number; values: number[]; caption: string; alt: (month: string) => string }) {
  const peak = Math.max(1, ...values)
  const peakAt = Math.max(0, values.indexOf(peak))
  return (
    <View className="flex-1 gap-2">
      <AppText variant="subheading" color="muted">{caption}</AppText>
      <View
        className="min-h-[150px] flex-1 flex-row items-end gap-1"
        accessible
        accessibilityRole="image"
        accessibilityLabel={alt(formatDate(monthStart(year, peakAt), 'monthLong'))}
      >
        {values.map((v, i) => (
          <View
            key={i}
            className={`flex-1 rounded-t ${v === peak ? 'bg-brand-700' : 'bg-brand-300'}`}
            style={{ height: `${Math.max(2, Math.round((v / peak) * 100))}%` }}
          />
        ))}
      </View>
      <View className="flex-row gap-1" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {values.map((_, i) => (
          <AppText key={i} variant="caption" color="muted" className="flex-1 text-center text-[11px]">
            {Array.from(formatDate(monthStart(year, i), 'monthShort'))[0]}
          </AppText>
        ))}
      </View>
    </View>
  )
}

export function TotalCard({ review, weightUnit, active = true }: CardProps) {
  const { t } = useTranslation()
  const months = review.months ?? []
  if (countsReps(review)) {
    return (
      <View className="flex-1 gap-4">
        <CardHeader icon={Weight} label={t('yearReview.total.repsLabel')} />
        <Headline to={review.reps} label={headlineLabel(t, 'yearReview.total.reps', review.reps)} active={active} />
        <MonthBars
          year={review.year}
          values={months.map((m) => m.workouts)}
          caption={t('yearReview.total.byMonthWorkouts')}
          alt={(month) => t('yearReview.total.byMonthWorkoutsAlt', { month })}
        />
      </View>
    )
  }
  const cmp = volumeComparison(review.volume_lbs)
  const unit = weightShort(weightUnit)
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={Weight} label={t('yearReview.total.label')} />
      <CountUp to={displayVolume(review.volume_lbs, weightUnit)} format={big} active={active}>
        {(text) => <AppText variant="numeric" color="brand" className="text-[48px] leading-[54px]">{`${text} ${unit}`}</AppText>}
      </CountUp>
      {cmp ? (
        <View className="rounded-2xl bg-brand-500/10 px-4 py-3" accessible accessibilityLabel={t('yearReview.total.compareLead', { object: t(`yearReview.total.compare.${cmp.key}`, { count: cmp.count }) })}>
          <AppText variant="caption" color="secondary">{t('yearReview.total.compareIntro')}</AppText>
          <AppText variant="numeric" color="brand" className="text-[28px] leading-[34px]">{t(`yearReview.total.compare.${cmp.key}`, { count: cmp.count })}</AppText>
        </View>
      ) : null}
      <MonthBars
        year={review.year}
        values={months.map((m) => m.volume_lbs)}
        caption={t('yearReview.total.byMonth')}
        alt={(month) => t('yearReview.total.byMonthAlt', { month })}
      />
    </View>
  )
}

export function TopLiftsCard({ review }: CardProps) {
  const { t } = useTranslation()
  const { fontScale } = useWindowDimensions()
  const tint = useTint()
  const muscles = review.muscles ?? []
  const totalSets = muscles.reduce((n, m) => n + m.sets, 0)
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={Dumbbell} label={t('yearReview.top.label')} />
      <View className="gap-2">
        {(review.top_exercises ?? []).slice(0, 3).map((e, i) => (
          <View key={e.exercise_id} className="flex-row items-center gap-3 rounded-[14px] border border-surface-border px-3 py-2.5">
            <View className="h-8 w-8 items-center justify-center rounded-[10px] bg-brand-500/15">
              <AppText variant="subheading" style={{ color: tint }}>{String(i + 1)}</AppText>
            </View>
            <View className="flex-1">
              <AppText variant="bodySemibold" numberOfLines={2}>{e.name}</AppText>
              <AppText variant="caption" color="muted">{t('yearReview.top.workouts', { count: e.workouts, value: big(e.workouts) })}</AppText>
            </View>
          </View>
        ))}
      </View>
      {muscles.length > 0 ? (
        <View className="flex-1 justify-center gap-3">
          <Eyebrow>{t('yearReview.top.muscles')}</Eyebrow>
          {/* Wraps the list under the figures when the card is too narrow for both side by side. */}
          <View className="flex-row flex-wrap items-center gap-4">
            {/* BodyHeatMap scales to its container's width, so the column needs a fixed one. */}
            <View style={{ width: 168 }}><BodyHeatMap muscles={muscles} /></View>
            {/* Large system text needs the full width for a muscle name; stack under the figures. */}
            <View className={`${fontScale > 1.2 ? 'w-full' : 'min-w-[140px] flex-1'} gap-1.5`}>
              {muscles.slice(0, 4).map((m) => (
                <AppText key={m.muscle} variant="body">
                  <AppText variant="bodySemibold">{muscleChipLabel(m.muscle)}</AppText>
                  {` ${formatNumber((m.sets / Math.max(1, totalSets)) * 100, { decimals: 0 })}%`}
                </AppText>
              ))}
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}

export function RecordsCard({ review, weightUnit, active = true }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const tint = useTint()
  const tone = semanticInk[isDark ? 'dark' : 'light']
  const unit = weightShort(weightUnit)
  const w = (lbs: number) => formatNumber(displayWeight(lbs, weightUnit), { grouped: true })
  const { count, top } = review.records ?? { count: 0, top: [] }
  const list = top ?? []
  const hero = list.reduce<(typeof list)[number] | undefined>((best, r) => (!best || r.gain_lbs > best.gain_lbs ? r : best), undefined)
  const rest = list.filter((r) => r !== hero).slice(0, 2)
  const gain = (lbs: number) => (
    <View className="self-start rounded-full bg-success-500/15 px-2.5 py-1">
      <AppText variant="caption" className="font-sans-bold" style={{ color: tone.success }}>{`+${w(lbs)} ${unit}`}</AppText>
    </View>
  )
  if (count === 0) {
    return (
      <View className="flex-1 gap-4">
        <CardHeader icon={Trophy} label={t('yearReview.records.label')} />
        <View className="flex-1 items-center justify-center gap-4">
          <View className="h-[72px] w-[72px] items-center justify-center rounded-[22px] bg-brand-500/15">
            <Icon icon={Trophy} size={36} color={tint} />
          </View>
          <AppText variant="body" color="secondary" className="text-center text-[17px]">{t('yearReview.records.none')}</AppText>
        </View>
      </View>
    )
  }
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={Trophy} label={t('yearReview.records.label')} />
      <Headline to={count} label={headlineLabel(t, 'yearReview.records.count', count)} active={active} />
      <View className="flex-1 gap-3">
        {hero ? (
          <View className="gap-2 rounded-3xl bg-brand-500/10 p-5">
            <AppText variant="caption" color="muted" className="font-sans-semibold">{t('yearReview.records.biggest')}</AppText>
            <AppText variant="bodySemibold" className="text-xl" numberOfLines={2}>{hero.name}</AppText>
            <AppText variant="numeric" color="brand" className="text-[28px] leading-[34px]">{`${w(hero.before_lbs)} → ${w(hero.best_lbs)} ${unit}`}</AppText>
            {gain(hero.gain_lbs)}
          </View>
        ) : null}
        {rest.map((r) => (
          <View key={r.exercise_id} className="flex-row items-center justify-between gap-2 rounded-[14px] border border-surface-border p-3">
            <View className="flex-1">
              <AppText variant="bodySemibold" numberOfLines={2}>{r.name}</AppText>
              <AppText variant="caption" color="muted">{`${w(r.before_lbs)} → ${w(r.best_lbs)} ${unit}`}</AppText>
            </View>
            {gain(r.gain_lbs)}
          </View>
        ))}
      </View>
    </View>
  )
}

const RHYTHM_ICON = { morning: Sunrise, midday: Sun, evening: Sunset, night: Moon } as const

export function RhythmCard({ review }: CardProps) {
  const { t } = useTranslation()
  const bucket = timeOfDay(review.hours ?? [])
  const days = review.weekdays ?? []
  const peakDay = favouriteWeekday(days)
  const peakMonth = busiestMonth(review.months ?? [])
  const peakHour = usualHour(review.hours ?? []) ?? 0
  const dayMax = Math.max(1, ...days)
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={bucket ? RHYTHM_ICON[bucket] : Sun} label={t('yearReview.rhythm.label')} />
      <View className="gap-2">
        {bucket ? <AppText variant="display" headingLevel={3} className="text-[34px] leading-[38px]">{t(`yearReview.rhythm.${bucket}`)}</AppText> : null}
        {bucket ? (
          <AppText variant="body" color="secondary" className="text-base">
            {t('yearReview.rhythm.usual', { time: formatDate(new Date(2000, 0, 1, peakHour), 'time') })}
          </AppText>
        ) : null}
        {peakMonth !== null ? (
          <AppText variant="body" color="secondary" className="text-base">
            {t('yearReview.rhythm.busiest', { month: formatDate(monthStart(review.year, peakMonth), 'monthLong') })}
          </AppText>
        ) : null}
      </View>
      <View className="flex-1 gap-2">
        <AppText variant="subheading" color="muted">{t('yearReview.rhythm.byWeekday')}</AppText>
        <View className="flex-1 justify-center gap-3">
          {days.map((n, i) => (
            <View key={i} className="min-h-8 flex-row items-center gap-2">
              <AppText variant="bodySemibold" className="min-w-10 shrink-0 text-sm">{weekdayName(i)}</AppText>
              <View className="h-4 flex-1 rounded-md bg-surface-muted">
                <View className={`h-4 rounded-md ${i === peakDay ? 'bg-brand-700' : 'bg-brand-300'}`} style={{ width: `${Math.round((n / dayMax) * 100)}%` }} />
              </View>
              <AppText variant="caption" color="muted" className="min-w-7 shrink-0 text-right text-sm">{big(n)}</AppText>
            </View>
          ))}
        </View>
      </View>
    </View>
  )
}

function Tile({ value, label, icon }: { value: string; label: string; icon: LucideIcon }) {
  const tint = useTint()
  return (
    <View className="min-h-[96px] flex-1 justify-between rounded-2xl bg-brand-500/10 p-3.5">
      <View className="items-end"><Icon icon={icon} size={18} color={tint} /></View>
      <View>
        <AppText variant="numeric" color="brand" className="text-[24px] leading-[28px]">{value}</AppText>
        <AppText variant="caption" className="mt-0.5 font-sans-semibold">{label}</AppText>
      </View>
    </View>
  )
}

export function SummaryCard({ review, name, weightUnit }: CardProps) {
  const { t } = useTranslation()
  const tr = t as unknown as Translate
  const fav = (review.top_exercises ?? [])[0]
  const reps = countsReps(review)
  const tiles = [
    { ...splitValue(tr, 'yearReview.summary.workouts', big(review.workouts), review.workouts), icon: CalendarDays },
    reps
      ? { ...splitValue(tr, 'yearReview.summary.reps', big(review.reps), review.reps), icon: Weight }
      : { ...splitValue(tr, 'yearReview.summary.lifted', volumeText(review.volume_lbs, weightUnit)), icon: Weight },
    { ...splitValue(tr, 'yearReview.summary.records', big(review.records?.count ?? 0), review.records?.count ?? 0), icon: Trophy },
    { ...splitValue(tr, 'yearReview.summary.training', hoursOf(review.duration_seconds)), icon: Dumbbell },
  ]
  const year = String(review.year)
  return (
    <View className="flex-1 gap-4">
      <CardHeader icon={Award} label={name ? t('yearReview.summary.label', { name, year }) : year} />
      <AppText variant="display" headingLevel={3} className="text-[32px]">{t('yearReview.summary.title')}</AppText>
      <View className="flex-1 gap-2.5">
        <View className="flex-1 flex-row gap-2.5">
          <Tile {...tiles[0]} />
          <Tile {...tiles[1]} />
        </View>
        <View className="flex-1 flex-row gap-2.5">
          <Tile {...tiles[2]} />
          <Tile {...tiles[3]} />
        </View>
      </View>
      {fav ? (
        <Card className="rounded-2xl px-3.5 py-3">
          <AppText variant="caption" color="muted" className="font-sans-semibold">{t('yearReview.summary.favourite')}</AppText>
          <AppText variant="bodySemibold" className="mt-0.5 text-lg">
            {`${fav.name} · ${t('yearReview.top.workouts', { count: fav.workouts, value: big(fav.workouts) })}`}
          </AppText>
        </Card>
      ) : null}
      <AppText variant="caption" color="muted">{t('yearReview.footer')}</AppText>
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
