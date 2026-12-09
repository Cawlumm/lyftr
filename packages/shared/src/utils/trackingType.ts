import type { TFunction } from 'i18next'
import trackingTypes from './trackingTypes.json'
import { formatNumber } from './number'
import { displayWeight } from './weight'
import { metersToDisplay, distanceUnitLabel } from './distance'
import { fmtClock } from './workoutSets'
import { formatDuration } from './duration'

// What an exercise asks a set for. The exercise says what to ask for; the set says what it
// is: inputs come from the resolved type, but how a logged set reads and whether it counts
// in a stat comes from the fields it holds, so a type can change and old sets still read.
export type TrackingType = 'weight_reps' | 'reps' | 'time' | 'distance_time' | 'time_weight'

export const TRACKING_TYPES = trackingTypes.types as TrackingType[]

export const DEFAULT_TRACKING_TYPE: TrackingType = 'weight_reps'

// The only reader of exercise.tracking_type. A server or a persisted session that predates
// the field, or a value from a newer one, reads as the default.
export function trackingTypeOf(exercise?: { tracking_type?: string } | null): TrackingType {
  const v = exercise?.tracking_type
  return TRACKING_TYPES.includes(v as TrackingType) ? (v as TrackingType) : DEFAULT_TRACKING_TYPE
}

export interface SetInputs {
  weight: boolean
  reps: boolean
  duration: boolean
  distance: boolean
}

const INPUTS: Record<TrackingType, SetInputs> = {
  weight_reps: { weight: true, reps: true, duration: false, distance: false },
  reps: { weight: false, reps: true, duration: false, distance: false },
  time: { weight: false, reps: false, duration: true, distance: false },
  distance_time: { weight: false, reps: false, duration: true, distance: true },
  time_weight: { weight: true, reps: false, duration: true, distance: false },
}

export const setInputs = (type: TrackingType): SetInputs => INPUTS[type]

export interface SetValues {
  reps?: number | null
  weight?: number | null
  duration?: number | null
  distance?: number | null
  is_warmup?: boolean
}

// Does this set count for weight stats (volume, PRs, 1RM). SQL twin: `s.is_warmup = 0 AND
// s.reps >= 1`. No join on the type, on purpose: a weighted plank is not a "45 x 0" PR.
export const countsForWeightStats = (set: SetValues): boolean => !set.is_warmup && (set.reps ?? 0) >= 1

export function isSetLogged(set: SetValues, type: TrackingType): boolean {
  const reps = set.reps ?? 0
  const duration = set.duration ?? 0
  const distance = set.distance ?? 0
  switch (type) {
    case 'weight_reps':
    case 'reps':
      return reps >= 1
    case 'time':
    case 'time_weight':
      return duration > 0
    case 'distance_time':
      return duration > 0 || distance > 0
  }
}

// What useTranslation().t is, so callers pass it as is. A bare (key) => string fits too.
type Translate = TFunction | ((key: string, opts?: Record<string, unknown>) => string)

// Pace as m:ss per km or mi; empty when either side is 0.
export function paceLabel(distanceM: number, durationS: number, weightUnit: string): string {
  if (!(distanceM > 0) || !(durationS > 0)) return ''
  const unit = distanceUnitLabel(weightUnit)
  return `${fmtClock(Math.round(durationS / metersToDisplay(distanceM, weightUnit)))} /${unit}`
}

// A logged set by the fields it holds, first match. Never by the exercise's type. markWarmup
// prefixes "W · " for text-only places (labels, history lines); chips draw their own badge.
export function formatSet(set: SetValues, opts: { unit: string; t: Translate; markWarmup?: boolean }): string {
  const text = formatSetFields(set, opts)
  return opts.markWarmup && set.is_warmup ? `${opts.t('workouts.set.warmupShort')} · ${text}` : text
}

function formatSetFields(set: SetValues, opts: { unit: string; t: Translate }): string {
  const { unit, t } = opts
  const reps = set.reps ?? 0
  const weight = set.weight ?? 0
  const duration = set.duration ?? 0
  const distance = set.distance ?? 0
  const w = () => `${formatNumber(displayWeight(weight, unit))} ${unit}`
  if (distance > 0) {
    const d = `${formatNumber(metersToDisplay(distance, unit), { decimals: 2 })} ${distanceUnitLabel(unit)}`
    return duration > 0 ? `${d} · ${formatDuration(duration)}` : d
  }
  if (duration > 0) return weight > 0 ? `${w()} · ${formatDuration(duration)}` : formatDuration(duration)
  if (reps >= 1) return weight > 0 ? `${w()} × ${reps}` : `${reps} × ${t('weight.bodyweightShort')}`
  return '—'
}
