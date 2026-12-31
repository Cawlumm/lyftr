import type { TFunction } from 'i18next'
import trackingTypes from './trackingTypes.json'
import { formatNumber } from './number'
import { displayWeight, weightShort } from './weight'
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

// Whether a set of this exercise is normally done with a load, so a missing weight is worth asking
// for. Some floor exercises are typed weight_reps: they show the field, and it may stay empty.
export const needsWeight = (exercise?: { tracking_type?: string; equipment?: string } | null): boolean =>
  setInputs(trackingTypeOf(exercise)).weight && !['body-only', 'none'].includes(exercise?.equipment ?? '')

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

// Pace as m:ss per km or mi; empty when either side is 0, or the unit is not known yet.
export function paceLabel(distanceM: number, durationS: number, distanceUnit: string): string {
  if (!(distanceM > 0) || !(durationS > 0) || distanceUnit === '') return ''
  const unit = distanceUnitLabel(distanceUnit)
  return `${fmtClock(Math.round(durationS / metersToDisplay(distanceM, distanceUnit)))} /${unit}`
}

// A logged set by the fields it holds, first match. Never by the exercise's type. markWarmup
// prefixes "W · " for text-only places (labels, history lines); chips draw their own badge.
export function formatSet(set: SetValues, opts: { unit: string; distanceUnit?: string; t: Translate; markWarmup?: boolean }): string {
  const text = formatSetFields(set, opts)
  return opts.markWarmup && set.is_warmup ? `${opts.t('workouts.set.warmupShort')} · ${text}` : text
}

function formatSetFields(set: SetValues, opts: { unit: string; distanceUnit?: string; t: Translate }): string {
  const { unit, t } = opts
  const distanceUnit = opts.distanceUnit ?? unit
  const reps = set.reps ?? 0
  const weight = set.weight ?? 0
  const duration = set.duration ?? 0
  const distance = set.distance ?? 0
  const w = () => `${formatNumber(displayWeight(weight, unit))} ${weightShort(unit)}`.trim()
  if (distance > 0) {
    const d = `${formatNumber(metersToDisplay(distance, distanceUnit), { decimals: 2 })} ${distanceUnitLabel(distanceUnit)}`.trim()
    return duration > 0 ? `${d} · ${formatDuration(duration)}` : d
  }
  if (duration > 0) return weight > 0 ? `${w()} · ${formatDuration(duration)}` : formatDuration(duration)
  // No weight is "none noted", not "bodyweight": a barbell set without one would read as a lie.
  if (reps >= 1) return weight > 0 ? `${w()} × ${reps}` : (t('common.count.reps', { count: reps }) as string)
  return '—'
}

export interface TargetValues {
  target_reps?: number
  target_weight?: number
  target_duration?: number
  target_distance?: number
}

// A planned set, by the same rules as a logged one. A hold is asked for in seconds ("20s"), as a
// person would say it, not as a clock.
export function formatTarget(set: TargetValues, opts: { unit: string; distanceUnit?: string; t: Translate }): string {
  const { target_reps: reps, target_weight: weight, target_duration: duration, target_distance: distance } = set
  const load = weight ? `${formatNumber(displayWeight(weight, opts.unit))} ${weightShort(opts.unit)}`.trim() : ''
  if (duration && !distance && duration < 120) {
    const time = opts.t('common.duration.seconds', { value: duration }) as string
    return load ? `${load} · ${time}` : time
  }
  if (load && !reps && !duration && !distance) return load
  return formatSetFields({ reps, weight, duration, distance }, opts)
}

// Same precedence as formatSetFields: distance, then duration, then reps, so a set is grouped
// under the field its text leads with.
const hasDistance = (s: SetValues) => (s.distance ?? 0) > 0
const hasTime = (s: SetValues) => (s.duration ?? 0) > 0 && (s.reps ?? 0) < 1 && !hasDistance(s)
const hasStrength = (s: SetValues) => !hasDistance(s) && !hasTime(s)

type SetKind = 'distance' | 'time' | 'strength'
const KIND_OF: Record<TrackingType, SetKind> = {
  weight_reps: 'strength', reps: 'strength', time: 'time', time_weight: 'time', distance_time: 'distance',
}
const KIND_TEST: Record<SetKind, (s: SetValues) => boolean> = { distance: hasDistance, time: hasTime, strength: hasStrength }

// The sets a summary or best set speaks about: the working sets of the exercise's own kind. A type
// changed after logging leaves sets of another kind behind; they show only when none match, so a
// cardio row is never drawn as "1 rep".
function summarySets<T extends SetValues>(sets: T[], type: TrackingType): { kind: SetKind; sets: T[] } | null {
  const working = sets.filter((s) => !s.is_warmup)
  const own = KIND_OF[type]
  for (const kind of [own, 'distance', 'time', 'strength'] as SetKind[]) {
    const match = working.filter(KIND_TEST[kind])
    if (match.length > 0) return { kind, sets: match }
  }
  return null
}

const pickMax = <T extends SetValues>(sets: T[], score: (s: SetValues) => number[]): T =>
  sets.reduce((best, s) => {
    const a = score(s)
    const b = score(best)
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? s : best
    return best
  }, sets[0])

// The set to show for an exercise by what it logs: heaviest (then most reps) for strength, longest
// distance for cardio, longest time for timed. Null with no working set.
export function bestSet<T extends SetValues>(sets: T[] | null | undefined, type: TrackingType): T | null {
  const group = summarySets(sets ?? [], type)
  if (!group) return null
  switch (group.kind) {
    case 'distance': return pickMax(group.sets, (s) => [s.distance ?? 0, s.duration ?? 0])
    case 'time': return pickMax(group.sets, (s) => [s.duration ?? 0, s.weight ?? 0])
    case 'strength': return pickMax(group.sets, (s) => [s.weight ?? 0, s.reps ?? 0])
  }
}

// One line for an exercise's row on Home. Cardio is the totals (distance and time add up across
// intervals); everything else is the set count and the best set. Empty with no working set.
export function summarizeSets(sets: SetValues[] | null | undefined, type: TrackingType, opts: { unit: string; distanceUnit?: string; t: Translate }): string {
  const group = summarySets(sets ?? [], type)
  if (!group) return ''
  if (group.kind === 'distance') {
    const distance = group.sets.reduce((n, s) => n + (s.distance ?? 0), 0)
    const duration = group.sets.reduce((n, s) => n + (s.duration ?? 0), 0)
    return formatSet({ distance, duration }, opts)
  }
  const best = bestSet(group.sets, type)!
  const text = formatSet(best, opts)
  return group.sets.length > 1 ? opts.t('home.lastWorkout.setsBest', { count: group.sets.length, best: text }) as string : text
}
