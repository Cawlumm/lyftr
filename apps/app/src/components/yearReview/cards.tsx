import { View, useWindowDimensions } from 'react-native'
import {
  busiestMonth, countsReps, dayToLocalDate, displayVolume, displayWeight, favouriteWeekday, formatDate, formatNumber, i18n,
  palette, semanticInk, timeOfDay, usualHour, useTranslation, volumeComparison, weightShort, type YearReview,
} from '@lyftr/shared'
import { AppText, Card, Icon } from '../ui'
import { Trophy } from '../ui/icons'
import { BodyHeatMap } from '../workouts/BodyHeatMap'
import { muscleChipLabel } from '../../utils/exerciseUtils'
import { useTheme } from '../../theme/useTheme'
import type { CardKind } from './types'

export interface CardProps {
  review: YearReview
  name: string | null
  weightUnit: 'lbs' | 'kg'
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

function Stat({ text }: { text: string }) {
  return (
    <View className="flex-1 justify-center rounded-2xl border border-surface-border p-3">
      <AppText variant="bodySemibold">{text}</AppText>
    </View>
  )
}

export function HelloCard({ review, name }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const year = String(review.year)
  return (
    <View className="flex-1 items-start justify-center gap-4">
      <View className="h-[72px] w-[72px] items-center justify-center rounded-[22px] bg-brand-500/15">
        <Icon icon={Trophy} size={36} color={isDark ? palette.brand[300] : palette.brand[700]} />
      </View>
      <AppText variant="display" headingLevel={2} className="text-[38px] leading-[42px]">
        {name ? t('yearReview.hello.title', { year, name }) : t('yearReview.hello.titleNoName', { year })}
      </AppText>
      <AppText variant="body" color="secondary" className="text-[17px] leading-6">{t('yearReview.hello.body')}</AppText>
    </View>
  )
}

const WEEK_COLUMNS = 13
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
    <View className="gap-1" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {rows.map((row, r) => (
        <View key={r} className="flex-row gap-1">
          {row.map((n, c) => (
            <View
              key={c}
              className={`aspect-square flex-1 rounded ${n === 0 ? 'bg-surface-muted' : ''}`}
              style={n ? { backgroundColor: ramp[Math.min(ramp.length - 1, Math.ceil((n / peak) * ramp.length) - 1)] } : undefined}
            />
          ))}
        </View>
      ))}
    </View>
  )
}

export function HowOftenCard({ review }: CardProps) {
  const { t } = useTranslation()
  return (
    <View className="gap-3.5">
      <Eyebrow>{t('yearReview.howOften.label')}</Eyebrow>
      <Headline {...splitValue(t as unknown as Translate, 'yearReview.howOften.workouts', big(review.workouts), review.workouts)} />
      <View className="flex-row gap-2.5">
        <Stat text={t('yearReview.howOften.time', { value: hoursOf(review.duration_seconds) })} />
        <Stat text={t('yearReview.howOften.streak', { count: review.best_week_streak })} />
      </View>
      <AppText variant="subheading" color="muted">{t('yearReview.howOften.weeksCaption')}</AppText>
      <View accessible accessibilityRole="image" accessibilityLabel={t('yearReview.howOften.weeksAlt', { active: review.active_weeks, total: (review.weeks ?? []).length })}>
        <WeekGrid weeks={review.weeks ?? []} />
      </View>
      <AppText variant="caption" color="muted">{t('yearReview.howOften.legend')}</AppText>
    </View>
  )
}

export function TotalCard({ review, weightUnit }: CardProps) {
  const { t } = useTranslation()
  if (countsReps(review)) {
    return (
      <View className="gap-3.5">
        <Eyebrow>{t('yearReview.total.repsLabel')}</Eyebrow>
        <Headline {...splitValue(t as unknown as Translate, 'yearReview.total.reps', big(review.reps), review.reps)} />
      </View>
    )
  }
  const cmp = volumeComparison(review.volume_lbs)
  const months = review.months ?? []
  const peak = Math.max(1, ...months.map((m) => m.volume_lbs))
  return (
    <View className="gap-3.5">
      <Eyebrow>{t('yearReview.total.label')}</Eyebrow>
      <AppText variant="numeric" color="brand" className="text-[48px] leading-[54px]">
        {`${big(displayVolume(review.volume_lbs, weightUnit))} ${weightShort(weightUnit)}`}
      </AppText>
      {cmp ? (
        <AppText variant="body" color="secondary" className="text-[17px]">
          {t('yearReview.total.compareLead', { object: t(`yearReview.total.compare.${cmp.key}`, { count: cmp.count }) })}
        </AppText>
      ) : null}
      <AppText variant="subheading" color="muted" className="mt-2">{t('yearReview.total.byMonth')}</AppText>
      <View
        className="h-[150px] flex-row items-end gap-1"
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('yearReview.total.byMonthAlt', { month: formatDate(monthStart(review.year, Math.max(0, months.findIndex((m) => m.volume_lbs === peak))), 'monthLong') })}
      >
        {months.map((m, i) => (
          <View
            key={i}
            className={`flex-1 rounded-t ${m.volume_lbs === peak ? 'bg-brand-700' : 'bg-brand-300'}`}
            style={{ height: `${Math.max(2, Math.round((m.volume_lbs / peak) * 100))}%` }}
          />
        ))}
      </View>
      <View className="flex-row gap-1" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {months.map((_, i) => (
          <AppText key={i} variant="caption" color="muted" className="flex-1 text-center text-[11px]">
            {Array.from(formatDate(monthStart(review.year, i), 'monthShort'))[0]}
          </AppText>
        ))}
      </View>
    </View>
  )
}

export function TopLiftsCard({ review }: CardProps) {
  const { t } = useTranslation()
  const { fontScale } = useWindowDimensions()
  const { isDark } = useTheme()
  const muscles = review.muscles ?? []
  const totalSets = muscles.reduce((n, m) => n + m.sets, 0)
  return (
    <View className="gap-3">
      <Eyebrow>{t('yearReview.top.label')}</Eyebrow>
      <View className="gap-2">
        {(review.top_exercises ?? []).slice(0, 3).map((e, i) => (
          <View key={e.exercise_id} className="flex-row items-center gap-3 rounded-[14px] border border-surface-border px-3 py-2.5">
            <View className="h-8 w-8 items-center justify-center rounded-[10px] bg-brand-500/15">
              <AppText variant="subheading" style={{ color: isDark ? palette.brand[300] : palette.brand[700] }}>{String(i + 1)}</AppText>
            </View>
            <View className="flex-1">
              <AppText variant="bodySemibold" numberOfLines={2}>{e.name}</AppText>
              <AppText variant="caption" color="muted">{t('yearReview.top.workouts', { count: e.workouts, value: big(e.workouts) })}</AppText>
            </View>
          </View>
        ))}
      </View>
      {muscles.length > 0 ? (
        <>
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
        </>
      ) : null}
    </View>
  )
}

export function RecordsCard({ review, weightUnit }: CardProps) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const tone = semanticInk[isDark ? 'dark' : 'light']
  const unit = weightShort(weightUnit)
  const w = (lbs: number) => formatNumber(displayWeight(lbs, weightUnit), { grouped: true })
  const { count, top } = review.records ?? { count: 0, top: [] }
  return (
    <View className="gap-3.5">
      <Eyebrow>{t('yearReview.records.label')}</Eyebrow>
      {count > 0 ? (
        <Headline {...splitValue(t as unknown as Translate, 'yearReview.records.count', big(count), count)} />
      ) : (
        <AppText variant="body" color="secondary" className="text-[17px]">{t('yearReview.records.none')}</AppText>
      )}
      <View className="gap-2">
        {(top ?? []).map((r) => (
          <View key={r.exercise_id} className="flex-row items-center justify-between gap-2 rounded-[14px] border border-surface-border p-3">
            <View className="flex-1">
              <AppText variant="bodySemibold" numberOfLines={2}>{r.name}</AppText>
              <AppText variant="caption" color="muted">{`${w(r.before_lbs)} \u2192 ${w(r.best_lbs)} ${unit}`}</AppText>
            </View>
            <View className="rounded-full bg-success-500/15 px-2.5 py-1">
              <AppText variant="caption" className="font-sans-bold" style={{ color: tone.success }}>{`+${w(r.gain_lbs)} ${unit}`}</AppText>
            </View>
          </View>
        ))}
      </View>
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
  const dayMax = Math.max(1, ...days)
  return (
    <View className="gap-3.5">
      <Eyebrow>{t('yearReview.rhythm.label')}</Eyebrow>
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
      <AppText variant="subheading" color="muted">{t('yearReview.rhythm.byWeekday')}</AppText>
      <View className="gap-1.5">
        {days.map((n, i) => (
          <View key={i} className="flex-row items-center gap-2">
            <AppText variant="bodySemibold" className="min-w-10 shrink-0 text-sm">{weekdayName(i)}</AppText>
            <View className="h-3 flex-1 rounded-md bg-surface-muted">
              <View className={`h-3 rounded-md ${i === peakDay ? 'bg-brand-700' : 'bg-brand-300'}`} style={{ width: `${Math.round((n / dayMax) * 100)}%` }} />
            </View>
            <AppText variant="caption" color="muted" className="min-w-7 shrink-0 text-right text-sm">{big(n)}</AppText>
          </View>
        ))}
      </View>
    </View>
  )
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View className="flex-1 rounded-2xl bg-brand-500/10 p-3.5">
      <AppText variant="numeric" color="brand" className="text-[26px]" numberOfLines={1} adjustsFontSizeToFit>{value}</AppText>
      <AppText variant="caption" className="mt-0.5 font-sans-semibold">{label}</AppText>
    </View>
  )
}

type Translate = (k: string, o: Record<string, unknown>) => string

// A count drawn big with its words beside it at a smaller size, so a long word ("entrenamientos")
// wraps whole instead of breaking mid-word at headline size.
function Headline({ value, label }: { value: string; label: string }) {
  return (
    <AppText variant="numeric" color="brand" className="text-[48px] leading-[54px]">
      {value}
      {label ? <AppText variant="numeric" color="brand" className="text-[26px] leading-[30px]">{` ${label}`}</AppText> : null}
    </AppText>
  )
}

// The leading count of a "{{value}} workouts" style phrase is drawn as the tile's number and
// the rest as its label, so one catalog line serves both.
function splitValue(t: (k: string, o: Record<string, unknown>) => string, key: string, value: string, count?: number) {
  const mark = '\u0000'
  const text = t(key, { value: mark, ...(count === undefined ? {} : { count }) })
  return { value, label: text.replace(mark, '').trim() }
}

export function SummaryCard({ review, name, weightUnit }: CardProps) {
  const { t } = useTranslation()
  const tr = t as unknown as (k: string, o: Record<string, unknown>) => string
  const fav = (review.top_exercises ?? [])[0]
  const tiles = [
    splitValue(tr, 'yearReview.summary.workouts', big(review.workouts), review.workouts),
    countsReps(review)
      ? splitValue(tr, 'yearReview.summary.reps', big(review.reps), review.reps)
      : splitValue(tr, 'yearReview.summary.lifted', volumeText(review.volume_lbs, weightUnit)),
    splitValue(tr, 'yearReview.summary.records', big(review.records?.count ?? 0), review.records?.count ?? 0),
    splitValue(tr, 'yearReview.summary.training', hoursOf(review.duration_seconds)),
  ]
  const year = String(review.year)
  return (
    <View className="flex-1 gap-3.5">
      <Eyebrow>{name ? t('yearReview.summary.label', { name, year }) : year}</Eyebrow>
      <AppText variant="display" headingLevel={3} className="text-[32px]">{t('yearReview.summary.title')}</AppText>
      <View className="flex-row gap-2.5">
        <Tile {...tiles[0]} />
        <Tile {...tiles[1]} />
      </View>
      <View className="flex-row gap-2.5">
        <Tile {...tiles[2]} />
        <Tile {...tiles[3]} />
      </View>
      {fav ? (
        <Card className="rounded-2xl px-3.5 py-3">
          <AppText variant="caption" color="muted" className="font-sans-semibold">{t('yearReview.summary.favourite')}</AppText>
          <AppText variant="bodySemibold" className="mt-0.5 text-lg">
            {`${fav.name} \u00b7 ${t('yearReview.top.workouts', { count: fav.workouts, value: big(fav.workouts) })}`}
          </AppText>
        </Card>
      ) : null}
      <AppText variant="caption" color="muted" className="mt-auto">{t('yearReview.footer')}</AppText>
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

export function CardView({ kind, ...props }: CardProps & { kind: CardKind }) {
  const Card = CARDS[kind]
  return <Card {...props} />
}
