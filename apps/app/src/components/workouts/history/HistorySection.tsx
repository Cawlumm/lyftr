import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { apiErrorCode, exerciseHistory, formatNumber, isNotFound, formatSets, uiMessage, useTranslation, type Exercise, type ExerciseSummary } from '@lyftr/shared'
import { AppText, Card, ErrorState, Skeleton, SkeletonStatRow, HistoryStatTile, interactive, linkProps } from '../../ui'
import { Calendar, ChevronRight, Gauge, Trophy } from '../../ui/icons'
import { useServerInfo } from '../../../lib/lyftr'
import { useTheme } from '../../../theme/useTheme'
import { HistoryEmpty } from './HistoryEmpty'
import { LastTimeRow } from './LastTimeRow'
import { LegacyHistory } from './LegacyHistory'
import { ProgressCard } from './ProgressCard'
import { RecordsGrid } from './RecordsGrid'
import { WorkoutRow } from './WorkoutRow'
import { repsText, weightText } from './format'
import { useExerciseHistory } from './useExerciseHistory'

function Tiles({ summary, unit }: { summary: ExerciseSummary; unit: string }) {
  const { t } = useTranslation()
  const best = summary.best_set
  const bestSet = !best ? '—' : summary.bodyweight ? repsText(best.reps) : formatSets([{ weight: best.weight, reps: best.reps }], unit, false)
  const second = summary.bodyweight
    ? { label: t('exercises.history.tiles.totalReps'), value: summary.bodyweight_records?.best_total_reps ? repsText(summary.bodyweight_records.best_total_reps.value) : '—' }
    : { label: t('exercises.history.tiles.estMax'), value: summary.est_1rm ? weightText(summary.est_1rm, unit) : '—' }
  return (
    <View className="flex-row gap-2.5">
      <HistoryStatTile icon={Trophy} tone="gold" label={t('exercises.history.tiles.bestSet')} value={bestSet} />
      <HistoryStatTile icon={Gauge} tone="brand" label={second.label} value={second.value} />
      <HistoryStatTile icon={Calendar} label={t('exercises.history.tiles.workouts')} value={formatNumber(summary.workouts, { decimals: 0 })} />
    </View>
  )
}

function Recent({ summary, unit, listHref }: { summary: ExerciseSummary; unit: string; listHref: string }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const rows = summary.recent ?? []
  const more = summary.workouts > rows.length
  const amount = formatNumber(summary.workouts, { decimals: 0 })
  return (
    <Card className="rounded-2xl pb-1.5">
      <View className="mb-2 flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-2">
          <Calendar size={20} color={accent} />
          <AppText variant="heading" numberOfLines={1} className="shrink">{t('exercises.history.recent.title')}</AppText>
        </View>
        <AppText variant="caption" color="muted" className="text-[13px]">
          {summary.workouts === 1
            ? t('exercises.history.recent.soFar', { count: summary.workouts, amount })
            : t('exercises.history.recent.total', { count: summary.workouts, amount })}
        </AppText>
      </View>
      {rows.map((entry, i) => (
        <WorkoutRow key={entry.workout_id} entry={entry} unit={unit} bodyweight={summary.bodyweight} divider={i < rows.length - 1 || more} />
      ))}
      {more ? (
        <Pressable
          {...linkProps(listHref, () => router.push(listHref as unknown as Href))}
          className={`min-h-[52px] flex-row items-center justify-center gap-1.5 active:opacity-70 ${interactive('hover:opacity-80')}`}
        >
          <AppText variant="bodySemibold" style={{ color: accent }}>{t('exercises.history.recent.seeAll', { count: summary.workouts, amount })}</AppText>
          <ChevronRight size={16} color={accent} strokeWidth={2.5} />
        </Pressable>
      ) : null}
    </Card>
  )
}

// The block under an exercise's title: last time, three headline tiles, your progress, personal
// records and recent workouts, or the one empty card. Its slot never changes: skeleton, error and
// content all sit in the same place. A server without the history endpoints keeps the old cards.
export function HistorySection({ exercise, unit, listHref }: { exercise: Exercise; unit: string; listHref: string }) {
  const { t } = useTranslation()
  const info = useServerInfo()
  // Unknown info (the probe failed and is not retried) tries the new endpoints anyway; an older
  // server answers them with a bare 404 (its router has no such route, so no API error code).
  const supported = exerciseHistory(info)
  const h = useExerciseHistory(exercise.id, supported || info === null)

  if (info !== null && !supported) return <LegacyHistory exerciseId={exercise.id} unit={unit} />
  if (h.summary.status === 'loading') return <HistorySkeleton />
  if (h.summary.status === 'error') {
    const cause = h.summary.error.cause
    if (info === null && isNotFound(cause) && !apiErrorCode(cause)) return <LegacyHistory exerciseId={exercise.id} unit={unit} />
    return (
      <Card className="rounded-2xl">
        <ErrorState title={t('exercises.history.loadFailed')} message={uiMessage(h.summary.error)} onRetry={h.retry} />
      </Card>
    )
  }
  const summary = h.summary.data
  if (summary.workouts === 0) return <HistoryEmpty exercise={exercise} />
  return (
    <View className="gap-4">
      {summary.last ? <LastTimeRow entry={summary.last} unit={unit} bodyweight={summary.bodyweight} /> : null}
      <Tiles summary={summary} unit={unit} />
      <ProgressCard summary={summary} unit={unit} range={h.range} onRange={h.setRange} progress={h.progress} onRetry={h.retryProgress} />
      <RecordsGrid summary={summary} unit={unit} />
      <Recent summary={summary} unit={unit} listHref={listHref} />
    </View>
  )
}

function HistorySkeleton() {
  const { t } = useTranslation()
  return (
    <View className="gap-4" accessibilityLabel={t('exercises.history.loading')} accessibilityLiveRegion="polite">
      <Skeleton height={72} radius={16} />
      <SkeletonStatRow />
      <Skeleton height={380} radius={16} />
    </View>
  )
}
