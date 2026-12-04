import type { ExerciseProgressPoint, ExerciseSummary, HistorySet } from '../types'
import { i18n } from '../i18n'
import { displayWeight } from './weight'
import { formatNumber } from './number'

export type ExerciseMetricId = 'est_1rm' | 'max_weight' | 'volume' | 'best_reps' | 'total_reps' | 'max_added'

// kind picks the converter (weight -> displayWeight, volume -> displayVolume, reps -> none),
// the unit, and the trend wording.
export type ExerciseMetricKind = 'weight' | 'volume' | 'reps'

export interface ExerciseMetric {
  id: ExerciseMetricId
  kind: ExerciseMetricKind
  labelKey: string
  helpKey: string
  // Raw server value (lbs or reps); null when the point has none.
  value: (p: ExerciseProgressPoint) => number | null
}

const metric = (id: ExerciseMetricId, kind: ExerciseMetricKind): ExerciseMetric => ({
  id,
  kind,
  labelKey: `exercises.history.metric.${id}.label`,
  helpKey: `exercises.history.metric.${id}.help`,
  value: (p) => p[id],
})

const WEIGHTED: ExerciseMetric[] = [metric('est_1rm', 'weight'), metric('max_weight', 'weight'), metric('volume', 'volume')]
const BODYWEIGHT: ExerciseMetric[] = [metric('best_reps', 'reps'), metric('total_reps', 'reps'), metric('max_added', 'weight')]

export const metricsFor = (bodyweight: boolean): ExerciseMetric[] => (bodyweight ? BODYWEIGHT : WEIGHTED)

export interface SeriesPoint {
  point: ExerciseProgressPoint
  value: number
}

// A point with no value (null, 0, NaN) is not charted: 0 means "nothing logged" for every metric.
export const seriesFor = (points: ExerciseProgressPoint[] | null | undefined, m: ExerciseMetric): SeriesPoint[] => {
  const out: SeriesPoint[] = []
  for (const point of points ?? []) {
    const value = m.value(point)
    if (value != null && Number.isFinite(value) && value > 0) out.push({ point, value })
  }
  return out
}

export interface Trend {
  first: number
  last: number
  delta: number
  // Whole percent of first; null when first is not > 0.
  pct: number | null
}

export const trend = (series: { value: number }[]): Trend | null => {
  if (series.length < 2) return null
  const first = series[0].value
  const last = series[series.length - 1].value
  const delta = last - first
  return { first, last, delta, pct: first > 0 ? Math.round((delta / first) * 100) : null }
}

export const SET_SEPARATOR = ' · '

export function formatSets(sets: HistorySet[] | null | undefined, unit: string, bodyweight: boolean): string {
  const list = sets ?? []
  if (list.length === 0) return ''
  if (!bodyweight) {
    return list
      .map((s) => i18n.t('exercises.history.units.set', { weight: formatNumber(displayWeight(s.weight, unit)), reps: formatNumber(s.reps, { decimals: 0 }) }))
      .join(SET_SEPARATOR)
  }
  const parts = list.map((s) =>
    s.weight > 0
      ? i18n.t('exercises.history.units.addedSet', { weight: formatNumber(displayWeight(s.weight, unit)), reps: formatNumber(s.reps, { decimals: 0 }) })
      : formatNumber(s.reps, { decimals: 0 }),
  )
  const last = list[list.length - 1].reps
  return i18n.t('exercises.history.units.repsList', { count: last, list: parts.join(SET_SEPARATOR) })
}

export type RangeKey = '30' | '90' | '365' | 'all'

// The smallest window with a chart to draw (two workouts); All when none has.
export const defaultRange = (counts: ExerciseSummary['range_counts'] | null | undefined): RangeKey => {
  for (const k of ['30', '90', '365', 'all'] as const) if ((counts?.[k] ?? 0) >= 2) return k
  return 'all'
}
