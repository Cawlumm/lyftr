import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { router, type Href } from 'expo-router'
import { apiErrorCode, bestSetOf, exerciseHistory, formatNumber, isNotFound, uiMessage, useTranslation, workoutDay, type Exercise, type ExerciseProgressPoint, type ExerciseSummary } from '@lyftr/shared'
import { AppText, ErrorState, Skeleton, interactive, linkProps } from '../../ui'
import { useServerInfo } from '../../../lib/lyftr'
import { LiftStage, sidePlates, type Plates } from '../../exercises/LiftThing'
import { SetPlates } from '../../exercises/SetPlates'
import { usePlates } from '../../exercises/useDone'
import { pastDay } from '../../exercises/words'
import { setSpoken, setValue } from '../../progress/words'
import { LegacyHistory } from './LegacyHistory'
import { ProgressCard, shownDay, type Shown } from './ProgressCard'
import { RecordsGrid } from './RecordsGrid'
import { openWorkout, workoutHref } from './links'
import { useExerciseHistory } from './useExerciseHistory'

// The best set really lifted: the thing it was, the numbers, and the day. While a session of the line
// under it is pointed at, that session's best set is on the bar instead. A tap opens the workout.
function Best({ exercise, summary, unit, plates, points, shown }: {
  exercise: Exercise; summary: ExerciseSummary; unit: string; plates: Plates
  /** Every session the line can point at. */
  points: ExerciseProgressPoint[]
  shown: Shown | null
}) {
  const { t } = useTranslation()
  const { best_set, bodyweight, records } = summary
  const of = useMemo(() => ({ ...exercise, bodyweight, heaviest: Math.max(best_set?.weight ?? 0, ...(records ?? []).map((r) => r.weight ?? 0)) }), [exercise, bodyweight, best_set, records])
  const all = useMemo(() => [...points.map((p) => bestSetOf(p.sets ?? [], bodyweight)), best_set].filter((s) => !!s), [points, bodyweight, best_set])
  const then = shown ? bestSetOf(shown.point.sets ?? [], bodyweight) : undefined
  if (!best_set) return null
  const best = then ?? best_set
  const lift = { best, of }
  const head = shown && then ? shownDay(shown, t) : t('exercises.history.bestOn', { day: pastDay(workoutDay(best_set), t, true) })
  const side = sidePlates(lift, plates)
  const perSide = side.length ? t('exercises.history.perSide', { plates: side.map((p) => formatNumber(p, { decimals: 2 })).join(' + ') }) : ' '
  // A point that is a week or a month has no one workout to open.
  const id = shown && then ? (shown.bucket === 'workout' ? shown.point.workout_id : undefined) : best_set.workout_id
  const inside = (
    <>
      <LiftStage lift={lift} plates={plates} all={all} />
      <AppText variant="display" className="text-center text-[38px] leading-[45px]" style={{ fontVariant: ['tabular-nums'] }}>{setValue(best, bodyweight, unit, t)}</AppText>
      {/* Two lines whatever they say, so the line under the finger stays where it is. */}
      <AppText variant="body" color="secondary" numberOfLines={1} className="text-center">{head}</AppText>
      <AppText variant="body" color="secondary" numberOfLines={1} className="text-center" style={{ fontVariant: ['tabular-nums'] }}>{perSide}</AppText>
    </>
  )
  const label = `${head}: ${setSpoken(best, unit, t)}`
  if (id === undefined) return <View testID="best-set" accessible accessibilityLabel={label}>{inside}</View>
  return (
    <Pressable
      testID="best-set"
      {...linkProps(workoutHref(id), () => openWorkout(id))}
      accessibilityLabel={`${label}. ${t('exercises.history.openWorkout')}`}
      className={`active:opacity-80 ${interactive('hover:opacity-90', { inset: true })}`}
    >
      {inside}
    </Pressable>
  )
}

const NO_POINTS: ExerciseProgressPoint[] = []

// Every recent time as plates, newest first, and the way to all of them.
const Times = memo(function Times({ summary, unit, listHref }: { summary: ExerciseSummary; unit: string; listHref: string }) {
  const { t } = useTranslation()
  const rows = summary.recent?.length ? summary.recent : summary.last ? [summary.last] : []
  const amount = formatNumber(summary.workouts, { decimals: 0 })
  const best = summary.best_set
  return (
    <View className="gap-1">
      <View className="min-h-11 flex-row items-center justify-between gap-3">
        <AppText variant="heading" headingLevel={2} className="min-w-0 shrink">{t('exercises.history.times')}</AppText>
        <Pressable
          {...linkProps(listHref, () => router.push(listHref as unknown as Href))}
          accessibilityLabel={t('exercises.history.recent.seeAll', { count: summary.workouts, amount })}
          className={`min-h-11 min-w-11 items-center justify-center px-1 active:opacity-70 ${interactive('hover:opacity-80')}`}
        >
          <AppText variant="bodySemibold" color="brand">{t('exercises.history.all', { amount })}</AppText>
        </Pressable>
      </View>
      {rows.map((entry, i) => {
        const day = pastDay(workoutDay(entry), t)
        return (
          <SetPlates
            key={entry.workout_id}
            day={day}
            record={entry.is_record ? t('exercises.history.recent.record') : undefined}
            sets={entry.sets}
            best={best && best.workout_id === entry.workout_id ? entry.sets.findIndex((s) => s.reps === best.reps && Math.abs(s.weight - best.weight) < 0.005) : -1}
            unit={unit}
            href={workoutHref(entry.workout_id)}
            label={[i === 0 ? t('exercises.history.lastTimeRow', { day }) : day, entry.name, entry.is_record ? t('exercises.history.recent.record') : ''].filter(Boolean).join(', ')}
          />
        )
      })}
    </View>
  )
})

// What this person has done with the exercise: the best, how it moved right under it, every time and
// the reps table. Nothing at all for one never done: the page goes straight to how it is done. A server
// without the history endpoints keeps the old cards.
export function HistorySection({ exercise, unit, listHref, arrange, onNever }: {
  exercise: Exercise
  unit: string
  listHref: string
  /** Puts the two halves where a wide page wants them; without it they stand in one column. */
  arrange?: (top: ReactNode, rest: ReactNode) => ReactNode
  /** Whether this one was never done, once known: the page then leads with the steps. */
  onNever?: (never: boolean) => void
}) {
  const { t } = useTranslation()
  const info = useServerInfo()
  const plates = usePlates()
  // Unknown info (the probe failed and is not retried) tries the new endpoints anyway; an older
  // server answers them with a bare 404 (its router has no such route, so no API error code).
  const supported = exerciseHistory(info)
  const h = useExerciseHistory(exercise.id, supported || info === null)
  const [shown, setShown] = useState<Shown | null>(null)
  const points = h.progress.status === 'ready' ? h.progress.data?.points : undefined
  const never = h.summary.status === 'ready' && h.summary.data.workouts === 0
  useEffect(() => { onNever?.(never) }, [never, onNever])
  const place = arrange ?? ((top: ReactNode, rest: ReactNode) => (top || rest ? <View className="gap-6">{top}{rest}</View> : null))

  if (info !== null && !supported) return <>{place(null, <LegacyHistory exerciseId={exercise.id} unit={unit} />)}</>
  if (h.summary.status === 'loading') return <>{place(<HistorySkeleton />, null)}</>
  if (h.summary.status === 'error') {
    const cause = h.summary.error.cause
    if (info === null && isNotFound(cause) && !apiErrorCode(cause)) return <>{place(null, <LegacyHistory exerciseId={exercise.id} unit={unit} />)}</>
    return <>{place(<ErrorState title={t('exercises.history.loadFailed')} message={uiMessage(h.summary.error)} onRetry={h.retry} />, null)}</>
  }
  const summary = h.summary.data
  if (summary.workouts === 0) return <>{place(null, null)}</>
  return (
    <>
      {place(
        <View className="gap-4">
          <Best exercise={exercise} summary={summary} unit={unit} plates={plates} points={points ?? NO_POINTS} shown={shown} />
          <ProgressCard summary={summary} unit={unit} range={h.range} onRange={h.setRange} progress={h.progress} onRetry={h.retryProgress} onShow={setShown} />
        </View>,
        <View className="gap-6">
          <Times summary={summary} unit={unit} listHref={listHref} />
          <RecordsGrid summary={summary} unit={unit} />
        </View>,
      )}
    </>
  )
}

function HistorySkeleton() {
  const { t } = useTranslation()
  return (
    <View className="gap-4" accessibilityLabel={t('exercises.history.loading')} accessibilityLiveRegion="polite">
      <Skeleton height={140} radius={16} />
      <Skeleton height={72} radius={16} />
      <Skeleton height={260} radius={16} />
    </View>
  )
}
