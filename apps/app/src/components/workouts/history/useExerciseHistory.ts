import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { defaultRange, type ExerciseProgress, type ExerciseSummary, type RangeKey, type UiMessage } from '@lyftr/shared'
import { client } from '../../../lib/lyftr'
import { useFree } from '../../../shop/free'

export const RANGE_DAYS: Record<RangeKey, number | undefined> = { '30': 30, '90': 90, '365': 365, all: undefined }
/** The same as months, which the free limit is told in; null is all of them. */
export const RANGE_MONTHS: Record<RangeKey, number | null> = { '30': 1, '90': 3, '365': 12, all: null }
const LONGEST_FIRST: readonly RangeKey[] = ['all', '365', '90', '30']

type Load<T> = { status: 'loading' } | { status: 'error'; error: UiMessage } | { status: 'ready'; data: T }

export interface ExerciseHistory {
  summary: Load<ExerciseSummary>
  range: RangeKey
  setRange: (r: RangeKey) => void
  /** The chosen range's points; loading while a range is in flight, idle (null data) when it needs none. */
  progress: Load<ExerciseProgress | null>
  retry: () => void
  retryProgress: () => void
}

// The summary loads once per exercise; the chart's progress loads per range, and a range that is
// changed again before it answers is dropped. A range with fewer than two workouts draws no chart,
// so it is not fetched unless its one workout is the big number. Coming back to the screen
// refetches both without clearing what is shown.
export function useExerciseHistory(exerciseId: number, enabled = true): ExerciseHistory {
  const [summary, setSummary] = useState<Load<ExerciseSummary>>({ status: 'loading' })
  const [picked, setPicked] = useState<RangeKey>('90')
  // What is asked for, or the longest stretch that is free.
  const { reaches } = useFree()
  const range = reaches(RANGE_MONTHS[picked]) ? picked : LONGEST_FIRST.find((k) => reaches(RANGE_MONTHS[k])) ?? '30'
  const [progressState, setProgress] = useState<{ id: number; range: RangeKey; load: Load<ExerciseProgress | null> }>({ id: exerciseId, range: '90', load: { status: 'loading' } })
  const [summaryKey, setSummaryKey] = useState(0)
  const [progressKey, setProgressKey] = useState(0)
  const [focusKey, setFocusKey] = useState(0)
  const focusedOnce = useRef(false)
  const quiet = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) { focusedOnce.current = true; return }
    quiet.current = true
    setFocusKey((k) => k + 1)
  }, []))

  useEffect(() => {
    if (!enabled || !exerciseId) return
    let cancelled = false
    const refresh = quiet.current
    quiet.current = false
    if (!refresh) setSummary({ status: 'loading' })
    client.exerciseAPI
      .getSummary(exerciseId)
      .then((data) => {
        if (cancelled) return
        if (!refresh) setPicked(defaultRange(data.range_counts))
        setSummary({ status: 'ready', data })
      })
      .catch((cause) => { if (!cancelled && !refresh) setSummary({ status: 'error', error: { key: 'exercises.history.loadFailed', cause } }) })
    return () => { cancelled = true }
  }, [exerciseId, enabled, summaryKey, focusKey])

  const total = summary.status === 'ready' ? summary.data.workouts : 0
  const inRange = summary.status === 'ready' ? summary.data.range_counts?.[range] ?? 0 : 0
  const needed = summary.status === 'ready' && total >= 2 && inRange >= 1

  useEffect(() => {
    if (!enabled || !exerciseId || summary.status !== 'ready') return
    if (!needed) { setProgress({ id: exerciseId, range, load: { status: 'ready', data: null } }); return }
    let cancelled = false
    // Same range, already showing data: refetch behind it rather than flashing the skeleton.
    setProgress((cur) => (cur.id === exerciseId && cur.range === range && cur.load.status === 'ready' ? cur : { id: exerciseId, range, load: { status: 'loading' } }))
    client.exerciseAPI
      .getProgress(exerciseId, RANGE_DAYS[range])
      .then((data) => { if (!cancelled) setProgress({ id: exerciseId, range, load: { status: 'ready', data } }) })
      .catch((cause) => { if (!cancelled) setProgress((cur) => (cur.id === exerciseId && cur.range === range && cur.load.status === 'ready' ? cur : { id: exerciseId, range, load: { status: 'error', error: { key: 'exercises.history.loadFailed', cause } } })) })
    return () => { cancelled = true }
  }, [exerciseId, enabled, summary.status, needed, range, progressKey, focusKey])

  // Data for another range never shows under this range's label.
  const progress: Load<ExerciseProgress | null> = progressState.id === exerciseId && progressState.range === range ? progressState.load : { status: 'loading' }
  const retry = useCallback(() => setSummaryKey((k) => k + 1), [])
  const retryProgress = useCallback(() => setProgressKey((k) => k + 1), [])
  return { summary, range, setRange: setPicked, progress, retry, retryProgress }
}
