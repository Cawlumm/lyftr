import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { Platform, Pressable, useWindowDimensions, View } from 'react-native'
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg'
import {
  bestSetOf, formatDay, formatDayInYear, formatNumber, otherYear, metricsFor, seriesFor, useTranslation, weightShort, workoutDay,
  type ExerciseMetric, type ExerciseProgress, type ExerciseSummary, type RangeKey, type SeriesPoint, type Translate, type UiMessage, uiMessage,
} from '@lyftr/shared'
import { AppText, ErrorState, SegmentedControl, Skeleton, interactive } from '../../ui'
import { Search } from '../../ui/icons'
import { LINE } from '../ExerciseHistoryChart'
import { setSpoken, setValue } from '../../progress/words'
import { useTheme } from '../../../theme/useTheme'
import { openPro, useFree } from '../../../shop/free'
import { ProMark } from '../../pro/ProMark'
import { RANGE_MONTHS } from './useExerciseHistory'
import { MetricChips } from './MetricChips'
import { metricChange, metricFigure, metricNumber, metricText, repsText } from './format'
import { SessionLine, type Session } from './SessionLine'

const CHART_HEIGHT = 176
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
  onShow?: (shown: Shown | null) => void
}

/** The session the reader has pointed at, for the bar over the card. */
export interface Shown { point: SeriesPoint['point']; bucket: ExerciseProgress['bucket'] }

/** "Dec 14", or "Week of Dec 14, 3 workouts" where a point is more than one of them. */
export const shownDay = ({ point, bucket }: Shown, t: Translate): string => {
  if (bucket === 'workout') return formatDayInYear(workoutDay(point))
  const day = point.bucket_day ?? workoutDay(point)
  const when = bucket === 'week'
    ? t('exercises.history.bucket.weekOf', { date: formatDayInYear(day) })
    : t('exercises.history.bucket.monthOf', { month: formatDay(day, 'monthYearLong') })
  return `${when}, ${t('exercises.history.bucket.workouts', { count: point.count, amount: formatNumber(point.count, { decimals: 0 }) })}`
}
// One session is a start: its dot stands where the line will begin, and the way on is drawn faintly.
function FirstSession({ summary, unit }: { summary: ExerciseSummary; unit: string }) {
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  const { t } = useTranslation()
  const first = summary.last ? bestSetOf(summary.last.sets ?? [], summary.bodyweight) : undefined
  const line = 44
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: 78 }} testID="first-session" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      {width > 0 ? (
        <Svg width={width} height={78}>
          <Path d={`M24 ${line}C${width * 0.4} ${line} ${width * 0.6} ${line - 22} ${width - 24} ${line - 24}`} fill="none" stroke={colors.txSecondary} strokeWidth={2} strokeDasharray={[2, 7]} strokeLinecap="round" opacity={0.7} />
          <Circle cx={width - 14} cy={line - 24} r={7} fill="none" stroke={colors.txSecondary} strokeWidth={2} opacity={0.7} />
          <Circle cx={12} cy={line} r={7} fill={LINE} />
          {first && unit ? <SvgText x={1} y={line - 16} fontSize={13} fontWeight="700" fill={colors.txPrimary}>{setValue(first, summary.bodyweight, unit, t)}</SvgText> : null}
          {summary.last ? <SvgText x={1} y={line + 26} fontSize={11} fill={colors.txSecondary}>{formatDay(workoutDay(summary.last), 'monthDay')}</SvgText> : null}
        </Svg>
      ) : null}
    </View>
  )
}

// "How it moved": the trend, a line with a dot for every session, how far back to look and what to
// draw. The session pointed at is handed up: the bar over this card takes on its plates.
export function ProgressCard({ summary, unit, range, onRange, progress, onRetry, onShow }: ProgressCardProps) {
  const { t } = useTranslation()
  const { colors, accent, brand } = useTheme()
  const bodyweight = summary.bodyweight
  const metrics = metricsFor(bodyweight)
  // The metric set changes with the exercise's mode: a chosen id the new set lacks falls to its first.
  const [metricId, setMetricId] = useState(metrics[0].id)
  const metric = metrics.find((m) => m.id === metricId) ?? metrics[0]
  const [kept, setKept] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const { reaches } = useFree()
  const toPro = () => openPro('chart')
  const narrow = useWindowDimensions().width < 360
  const rangeRef = useRef<ComponentRef<typeof View>>(null)

  const data = progress.status === 'ready' ? progress.data : null
  const series = seriesFor(data?.points, metric)
  const bucket = data?.bucket ?? 'workout'
  useEffect(() => { setKept(null); setHover(null) }, [metric.id, range, data])
  const at = hover ?? kept
  const point = at === null ? undefined : series[at]?.point
  useEffect(() => { onShow?.(point ? { point, bucket } : null) }, [point, bucket, onShow])
  useEffect(() => { if (!metrics.some((m) => m.id === metricId)) setMetricId(metrics[0].id) }, [bodyweight]) // eslint-disable-line react-hooks/exhaustive-deps

  const inRange = summary.range_counts?.[range] ?? 0
  const wUnit = weightShort(unit)

  const header = <AppText variant="heading" headingLevel={2}>{t('exercises.history.moved')}</AppText>

  if (summary.workouts < 2) {
    return (
      <View className="gap-2">
        {header}
        <FirstSession summary={summary} unit={unit} />
        <AppText variant="bodySemibold">{t('exercises.history.one.title')}</AppText>
        <AppText variant="caption" color="muted" className="text-[13px]">{t('exercises.history.one.body')}</AppText>
      </View>
    )
  }

  const rangeControl = (
    <SegmentedControl
      options={(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => ({ value: k, label: t(`exercises.history.${RANGE_LABEL[k]}`), pro: !reaches(RANGE_MONTHS[k]) }))}
      value={range}
      onChange={onRange}
      onPro={toPro}
      size={narrow ? 'sm' : 'md'}
    />
  )
  const allIsPro = !reaches(RANGE_MONTHS[ALL_TIME])
  const pressShowAll = () => {
    if (allIsPro) { toPro(); return }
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
      accessibilityLabel={allIsPro ? `${t('exercises.history.showAll')}, ${t('pro.tablePro')}` : undefined}
      className={`min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-xl bg-brand-500/15 px-3 active:opacity-70 ${interactive('hover:bg-brand-500/25')}`}
    >
      <AppText variant="bodySemibold" className="text-sm" style={{ color: accent }}>{t('exercises.history.showAll')}</AppText>
      {allIsPro ? <ProMark /> : null}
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
    const delta = metricChange(metric, first.value, last.value, unit)
    const note = inRange === 1
      ? t('exercises.history.oneInRange')
      : series.length >= 2
        ? t(`exercises.history.${delta > 0 ? 'up' : delta < 0 ? 'down' : 'same'}`, { amount: metric.kind === 'reps' ? repsText(Math.abs(delta)) : `${metricFigure(metric, Math.abs(delta))} ${wUnit}`.trim(), date: formatDayInYear(workoutDay(first.point)) })
        : formatDayInYear(workoutDay(last.point))
    // An axis that crosses a new year says which year each label is in.
    const spansYears = otherYear(workoutDay(first.point)) !== '' || workoutDay(first.point).slice(0, 4) !== workoutDay(last.point).slice(0, 4)
    const sessions: Session[] = series.map((s) => {
      const day = workoutDay(s.point)
      const top = bestSetOf(s.point.sets ?? [], bodyweight)
      return {
        date: bucket === 'month' ? formatDay(s.point.bucket_day ?? day, spansYears ? 'monthShortYear' : 'monthShort') : formatDay(day, spansYears ? 'monthDayYear' : 'monthDay'),
        value: metricNumber(metric, s.value, unit),
        best: s.point.is_record,
        said: [shownDay({ point: s.point, bucket }, t), metricText(metric, s.value, unit), top ? setSpoken(top, unit, t) : ''].filter(Boolean).join(', '),
      }
    })
    const format = (v: number) => (metric.kind === 'reps' ? metricFigure(metric, v) : `${metricFigure(metric, v)} ${wUnit}`.trim())
    const pointed = at === null ? undefined : series[at]
    body = (
      <>
        {/* One sentence over the line. With no line to draw, the value itself leads it. */}
        {series.length < 2 || inRange === 1 ? <AppText variant="display" style={{ fontVariant: ['tabular-nums'] }}>{metricText(metric, last.value, unit)}</AppText> : null}
        <AppText variant="bodySemibold" style={{ fontVariant: ['tabular-nums'] }}>{pointed ? `${shownDay({ point: pointed.point, bucket }, t)}: ${metricText(metric, pointed.value, unit)}` : note}</AppText>
        {inRange === 1 || series.length < 2 ? (
          showAll ? <View className="flex-row">{showAll}</View> : null
        ) : (
          <>
            <View testID="progress-chart" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: CHART_HEIGHT }}>
              <SessionLine
                data={sessions}
                width={width}
                height={CHART_HEIGHT}
                label={t(metric.labelKey as 'exercises.history.metric.est_1rm.label')}
                whole={metric.kind === 'reps'}
                format={format}
                over={hover}
                kept={kept}
                onShow={setHover}
                onKeep={(i) => { setKept(i); setHover(null) }}
              />
            </View>
            <View className="flex-row flex-wrap items-center gap-x-3.5 gap-y-1">
              <AppText variant="caption" color="muted" className="text-[13px]">
                {t(bucket === 'week' ? 'exercises.history.weekly' : bucket === 'month' ? 'exercises.history.monthly' : 'exercises.history.tapHint')}
              </AppText>
              {sessions.some((x) => x.best) ? (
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
    <View className="gap-3">
      {header}
      {body}
      <View ref={rangeRef} role="group" accessibilityLabel={t('exercises.history.rangeLabel')}>{rangeControl}</View>
      <MetricChips
        label={t('exercises.history.metricLabel')}
        value={metric.id}
        onChange={setMetricId}
        options={metrics.map((m) => ({ value: m.id, label: t(m.labelKey as 'exercises.history.metric.est_1rm.label') }))}
      />
      <AppText variant="caption" color="muted" className="text-[13px]">{t(metric.helpKey as 'exercises.history.metric.est_1rm.help')}</AppText>
      {bodyweight && !summary.bodyweight_records?.max_added ? <AppText variant="caption" color="muted" className="text-[13px]">{t('exercises.history.bwNote')}</AppText> : null}
    </View>
  )
}
