import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Platform, Pressable, useWindowDimensions, View } from 'react-native'
import {
  formatDay, formatDayInYear, formatNumber, otherYear, formatSets, metricsFor, seriesFor, trend, useTranslation, weightShort, workoutDay,
  type ExerciseMetric, type ExerciseProgress, type ExerciseSummary, type RangeKey, type SeriesPoint, type UiMessage, uiMessage,
} from '@lyftr/shared'
import { AppText, COMPACT_MAX_FONT_SCALE, Card, ErrorState, SegmentedControl, Skeleton, interactive, linkProps } from '../../ui'
import { ArrowDown, ArrowUp, Calendar, Info, Search, TrendingUp } from '../../ui/icons'
import { ExerciseHistoryChart, type ChartPoint } from '../ExerciseHistoryChart'
import { useTheme } from '../../../theme/useTheme'
import { MetricChips } from './MetricChips'
import { deltaText, metricNumber, metricText } from './format'
import { openWorkout, workoutHref } from './WorkoutRow'

const CHART_HEIGHT = 160
const ALL_TIME: RangeKey = 'all'
const RANGE_LABEL: Record<RangeKey, 'range.1m' | 'range.3m' | 'range.1y' | 'range.all'> = { '30': 'range.1m', '90': 'range.3m', '365': 'range.1y', all: 'range.all' }
const EMPTY_LABEL = { '30': 'rangeEmpty.1m', '90': 'rangeEmpty.3m', '365': 'rangeEmpty.1y' } as const

export type ProgressLoad = { status: 'loading' } | { status: 'error'; error: UiMessage } | { status: 'ready'; data: ExerciseProgress | null }

export interface ProgressCardProps {
  summary: ExerciseSummary
  unit: string
  range: RangeKey
  onRange: (r: RangeKey) => void
  progress: ProgressLoad
  onRetry: () => void
}

function TrendPill({ series, metric, unit }: { series: SeriesPoint[]; metric: ExerciseMetric; unit: string }) {
  const { t } = useTranslation()
  const { brand } = useTheme()
  const tr = trend(series)
  if (!tr || tr.delta === 0) return null
  const reps = metric.kind === 'reps'
  if (!reps && (tr.pct == null || tr.pct === 0)) return null
  const up = tr.delta > 0
  const text = reps
    ? deltaText(metric, tr.delta, unit)
    : t(up ? 'exercises.history.trendUpPct' : 'exercises.history.trendDownPct', { pct: formatNumber(Math.abs(tr.pct!), { decimals: 0 }) })
  const Arrow = up ? ArrowUp : ArrowDown
  const tone = up ? 'success' : 'warning'
  return (
    <View className={`flex-row items-center gap-1 rounded-full px-2.5 py-1 ${up ? 'bg-success-500/10' : 'bg-warning-500/10'}`}>
      <Arrow size={14} color={up ? brand.success : brand.warning} strokeWidth={2.5} />
      <AppText variant="caption" color={tone} className="font-sans-bold text-[13px]">{text}</AppText>
    </View>
  )
}

export function PickedBar({ point, metric, unit, bodyweight, bucket }: {
  point: SeriesPoint
  metric: ExerciseMetric
  unit: string
  bodyweight: boolean
  bucket: ExerciseProgress['bucket']
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const largeText = useWindowDimensions().fontScale > COMPACT_MAX_FONT_SCALE
  const p = point.point
  const value = metricText(metric, point.value, unit)
  if (bucket !== 'workout') {
    const day = p.bucket_day ?? workoutDay(p)
    const label = bucket === 'week'
      ? t('exercises.history.bucket.weekOf', { date: formatDayInYear(day) })
      : t('exercises.history.bucket.monthOf', { month: formatDay(day, 'monthYearLong') })
    const n = p.count
    return (
      <View className="min-h-[52px] justify-center rounded-2xl bg-tx-primary px-3 py-2.5">
        <AppText variant="subheading" color="inverse">{`${label} · ${value}`}</AppText>
        <AppText variant="caption" color="inverse" className="opacity-80">{t('exercises.history.bucket.workouts', { count: n, amount: formatNumber(n, { decimals: 0 }) })}</AppText>
      </View>
    )
  }
  const sets = formatSets(p.sets, unit, bodyweight)
  const day = formatDayInYear(workoutDay(p))
  return (
    <Pressable
      {...linkProps(workoutHref(p.workout_id), () => openWorkout(p.workout_id))}
      accessibilityLabel={`${day} · ${p.name} · ${value}. ${t('exercises.history.openWorkout')}`}
      className={`min-h-[52px] flex-row items-center gap-2.5 rounded-2xl bg-tx-primary px-3 py-2.5 active:opacity-80 ${interactive('hover:opacity-90')}`}
    >
      <Calendar size={18} color={colors.txInverse} />
      <View className="min-w-0 flex-1">
        {/* Only the name gives way on a narrow screen: the day and the value are what was picked.
            At a large font scale there is no room left for it on that line, so it gets its own. */}
        {largeText ? (
          <>
            <AppText variant="subheading" color="inverse">{`${day} · ${value}`}</AppText>
            <AppText variant="bodySemibold" color="inverse" numberOfLines={2}>{p.name}</AppText>
          </>
        ) : (
          <View className="flex-row items-baseline">
            <AppText variant="subheading" color="inverse" numberOfLines={1} className="mr-1 shrink-0">{`${day} ·`}</AppText>
            <AppText variant="subheading" color="inverse" numberOfLines={1} className="min-w-0 shrink">{p.name}</AppText>
            <AppText variant="subheading" color="inverse" numberOfLines={1} className="ml-1 shrink-0">{`· ${value}`}</AppText>
          </View>
        )}
        {sets ? <AppText variant="caption" color="inverse" className="opacity-80">{sets}</AppText> : null}
      </View>
      <AppText variant="bodySemibold" color="inverse" className="text-[13px]">{t('exercises.history.open')}</AppText>
    </Pressable>
  )
}

// "Your progress": a trend, what to chart, the big number, the chart with the workout you tapped,
// and how far back to look.
export function ProgressCard({ summary, unit, range, onRange, progress, onRetry }: ProgressCardProps) {
  const { t } = useTranslation()
  const { colors, accent, brand } = useTheme()
  const bodyweight = summary.bodyweight
  const metrics = metricsFor(bodyweight)
  // The metric set changes with the exercise's mode: a chosen id the new set lacks falls to its first.
  const [metricId, setMetricId] = useState(metrics[0].id)
  const metric = metrics.find((m) => m.id === metricId) ?? metrics[0]
  const [pinned, setPinned] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const narrow = useWindowDimensions().width < 360
  const rangeRef = useRef<ComponentRef<typeof View>>(null)

  const data = progress.status === 'ready' ? progress.data : null
  const series = seriesFor(data?.points, metric)
  const bucket = data?.bucket ?? 'workout'
  useEffect(() => { setPinned(null); setHover(null) }, [metric.id, range, data])
  useEffect(() => { if (!metrics.some((m) => m.id === metricId)) setMetricId(metrics[0].id) }, [bodyweight]) // eslint-disable-line react-hooks/exhaustive-deps

  const inRange = summary.range_counts?.[range] ?? 0
  const wUnit = weightShort(unit)

  const header = (
    <View className="flex-row items-center justify-between gap-2">
      <View className="min-w-0 flex-1 flex-row items-center gap-2">
        <TrendingUp size={20} color={accent} />
        <AppText variant="heading" numberOfLines={1} className="shrink">{t('exercises.history.progress.title')}</AppText>
      </View>
      {series.length >= 2 ? <TrendPill series={series} metric={metric} unit={unit} /> : null}
    </View>
  )

  if (summary.workouts < 2) {
    return (
      <Card className="gap-3.5 rounded-2xl">
        {header}
        <View className="items-center gap-2 rounded-2xl border border-dashed border-surface-border px-4 py-5">
          <View className="h-12 w-[120px] items-center justify-center">
            <TrendingUp size={36} color={colors.border} strokeWidth={2} />
          </View>
          <AppText variant="bodySemibold" className="text-center">{t('exercises.history.one.title')}</AppText>
          <AppText variant="caption" color="muted" className="text-center text-[13px]">{t('exercises.history.one.body')}</AppText>
        </View>
      </Card>
    )
  }

  const rangeControl = (
    <SegmentedControl
      options={(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => ({ value: k, label: t(`exercises.history.${RANGE_LABEL[k]}`) }))}
      value={range}
      onChange={onRange}
      size={narrow ? 'sm' : 'md'}
    />
  )
  const pressShowAll = () => {
    onRange(ALL_TIME)
    // Show all goes away with the empty range; on web, keep keyboard focus on the range control (now All).
    if (Platform.OS === 'web') {
      setTimeout(() => (rangeRef.current as unknown as HTMLElement | null)?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus(), 0)
    }
  }
  const showAll = range !== ALL_TIME ? (
    <Pressable
      accessibilityRole="button"
      onPress={pressShowAll}
      className={`min-h-[44px] justify-center rounded-xl bg-brand-500/15 px-3 active:opacity-70 ${interactive('hover:bg-brand-500/25')}`}
    >
      <AppText variant="bodySemibold" className="text-sm" style={{ color: accent }}>{t('exercises.history.showAll')}</AppText>
    </Pressable>
  ) : null

  let body: React.ReactNode
  if (progress.status === 'loading') {
    body = <Skeleton height={CHART_HEIGHT + 56} radius={12} />
  } else if (progress.status === 'error') {
    body = <ErrorState title={t('exercises.history.loadFailed')} message={uiMessage(progress.error)} onRetry={onRetry} />
  } else if (inRange === 0 && range !== 'all') {
    body = (
      <View className="flex-row items-center gap-3 rounded-2xl bg-surface-muted p-3.5">
        <Search size={22} color={colors.txMuted} />
        <View className="min-w-0 flex-1">
          <AppText variant="subheading">{t(`exercises.history.${EMPTY_LABEL[range as Exclude<RangeKey, 'all'>]}`)}</AppText>
          {summary.last ? (
            <AppText variant="caption" color="muted" className="text-[13px]">{t('exercises.history.lastDone', { date: formatDayInYear(workoutDay(summary.last)) })}</AppText>
          ) : null}
        </View>
        {showAll}
      </View>
    )
  } else if (series.length === 0) {
    body = <AppText variant="body" color="muted" className="py-6 text-center">{t('exercises.detail.noPeriodData')}</AppText>
  } else {
    const last = series[series.length - 1]
    const first = series[0]
    const delta = last.value - first.value
    const note = inRange === 1
      ? t('exercises.history.oneInRange')
      : series.length >= 2 && delta !== 0
        ? t('exercises.history.since', { delta: deltaText(metric, delta, unit), date: formatDayInYear(workoutDay(first.point)) })
        : formatDayInYear(workoutDay(last.point))
    // An axis that crosses a new year says which year each label is in.
    const spansYears = otherYear(workoutDay(first.point)) !== '' || workoutDay(first.point).slice(0, 4) !== workoutDay(last.point).slice(0, 4)
    const chartData: ChartPoint[] = series.map((s) => {
      const day = workoutDay(s.point)
      return {
        date: bucket === 'month' ? formatDay(s.point.bucket_day ?? day, spansYears ? 'monthShortYear' : 'monthShort') : formatDay(day, spansYears ? 'monthDayYear' : 'monthDay'),
        weight: metricNumber(metric, s.value, unit),
        sub: formatDay(day, 'monthDayYear'),
      }
    })
    const highlight = series.flatMap((s, i) => (s.point.is_record ? [i] : []))
    const picked = pinned != null ? series[pinned] : undefined
    const fmt = (v: number) => (metric.kind === 'reps' ? formatNumber(v, { decimals: 0, grouped: true }) : `${formatNumber(v, { decimals: metric.kind === 'volume' ? 0 : 1, grouped: true })} ${wUnit}`)
    body = (
      <>
        <View className="flex-row flex-wrap items-baseline gap-x-2">
          <AppText variant="display" style={{ fontSize: 34, lineHeight: 40, fontVariant: ['tabular-nums'] }}>{metricText(metric, last.value, unit)}</AppText>
          <AppText variant="body" color="muted" className="text-sm">{note}</AppText>
        </View>
        {inRange === 1 || series.length < 2 ? (
          showAll ? <View className="flex-row">{showAll}</View> : null
        ) : (
          <>
            <View testID="progress-chart" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: CHART_HEIGHT }}>
              <ExerciseHistoryChart
                data={chartData}
                width={width}
                unit={wUnit}
                height={CHART_HEIGHT}
                label={t(metric.labelKey as 'exercises.history.metric.est_1rm.label')}
                readoutNote={t(metric.labelKey as 'exercises.history.metric.est_1rm.label')}
                highlight={highlight}
                selected={hover}
                pinned={pinned}
                integerTicks={metric.kind === 'reps'}
                onSelect={setHover}
                onPick={(i) => { setPinned(i); setHover(null) }}
                formatValue={fmt}
                hideBubble
              />
            </View>
            {picked ? <PickedBar point={picked} metric={metric} unit={unit} bodyweight={bodyweight} bucket={bucket} /> : null}
            <View className="flex-row flex-wrap items-center gap-x-3.5 gap-y-1">
              <AppText variant="caption" color="muted" className="text-[13px]">
                {t(bucket === 'week' ? 'exercises.history.weekly' : bucket === 'month' ? 'exercises.history.monthly' : 'exercises.history.tapHint')}
              </AppText>
              {highlight.length > 0 ? (
                <View className="flex-row items-center gap-1.5">
                  <View className="h-3 w-3 rounded-full" style={{ backgroundColor: brand.warning }} />
                  <AppText variant="caption" color="muted" className="text-[13px]">{t('exercises.history.legendRecord')}</AppText>
                </View>
              ) : null}
            </View>
          </>
        )}
      </>
    )
  }

  return (
    <Card className="gap-3.5 rounded-2xl">
      {header}
      <MetricChips
        label={t('exercises.history.metricLabel')}
        value={metric.id}
        onChange={setMetricId}
        options={metrics.map((m) => ({ value: m.id, label: t(m.labelKey as 'exercises.history.metric.est_1rm.label') }))}
      />
      <View className="flex-row items-start gap-2 rounded-xl bg-surface-muted px-3 py-2.5">
        <View className="mt-0.5"><Info size={16} color={colors.txMuted} /></View>
        <AppText variant="caption" color="secondary" className="flex-1 text-[13px]">{t(metric.helpKey as 'exercises.history.metric.est_1rm.help')}</AppText>
      </View>
      {body}
      <View ref={rangeRef} role="group" accessibilityLabel={t('exercises.history.rangeLabel')}>{rangeControl}</View>
      {bodyweight && !summary.bodyweight_records?.max_added ? <AppText variant="caption" color="muted" className="text-[13px]">{t('exercises.history.bwNote')}</AppText> : null}
    </Card>
  )
}
