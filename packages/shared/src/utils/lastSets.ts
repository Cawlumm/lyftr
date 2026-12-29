import type { TFunction } from 'i18next'
import type * as types from '../types'
import { formatDayInYear, workoutDay } from './dateUtils'
import { formatSet, setInputs, trackingTypeOf, type TrackingType } from './trackingType'
import { setOrdinals } from './workoutSets'

// "Last time": what each exercise was last done with. One map, from three sources that agree on
// its shape: the server's answer, a workout just saved, and workouts still waiting to upload.

export type LastTimes = Readonly<Record<number, types.LastTime>>

const at = (t: { started_at: string }) => Date.parse(t.started_at) || 0

// The newest workout wins per exercise, whatever order they arrive in.
export function mergeLastTimes(into: LastTimes, list: readonly types.LastTime[]): LastTimes {
  if (list.length === 0) return into
  const out: Record<number, types.LastTime> = { ...into }
  for (const item of list) {
    const held = out[item.exercise_id]
    if (!held || at(item) >= at(held)) out[item.exercise_id] = item
  }
  return out
}

// What a POST /workouts body says, by the server's rules: working sets that hold something.
export function lastTimesOfPayload(payload: Record<string, any>, workoutId?: number): types.LastTime[] {
  const byExercise = new Map<number, types.LastTime>()
  for (const ex of payload.exercises ?? []) {
    const sets: types.LastSet[] = (ex.sets ?? [])
      .filter((s: any) => !s.is_warmup && (s.reps > 0 || s.duration > 0 || s.distance > 0))
      .map((s: any) => ({ reps: s.reps ?? 0, weight: s.weight ?? 0, duration: s.duration ?? 0, distance: s.distance ?? 0 }))
    if (sets.length === 0) continue
    const held = byExercise.get(ex.exercise_id)
    if (held) held.sets = [...held.sets, ...sets]
    else byExercise.set(ex.exercise_id, {
      exercise_id: ex.exercise_id, ...(workoutId != null && { workout_id: workoutId }), started_at: payload.started_at, tz_offset_minutes: payload.tz_offset_minutes, sets,
    })
  }
  return [...byExercise.values()]
}

// Working sets of the same exercise in the blocks above this one: a second block of an exercise
// carries on where the first left off.
export const setsBefore = (exercises: readonly types.ActiveSessionExercise[], exIdx: number): number =>
  exercises.slice(0, exIdx)
    .filter((e) => e.exercise_id === exercises[exIdx]?.exercise_id)
    .reduce((n, e) => n + e.sets.filter((s) => !s.is_warmup).length, 0)

// Last time's set at a working set's position; past the end it is the last one, and says so.
// Warm-ups have none.
export function lastSetFor(
  last: LastTimes, exerciseId: number, sets: readonly { is_warmup?: boolean }[], setIdx: number, before = 0,
): { time: types.LastTime; set: types.LastSet; past: boolean } | null {
  const time = last[exerciseId]
  const ordinal = setOrdinals([...sets])[setIdx]
  if (!time?.sets.length || !ordinal || ordinal.warmup) return null
  const position = before + ordinal.ordinal
  return { time, set: time.sets[Math.min(position, time.sets.length) - 1], past: position > time.sets.length }
}

// A set nothing has been done to since it was made from its target.
const untouched = (s: types.ActiveSessionSet) =>
  !s.completed && !s.duration && !s.distance && !s.rpe && s.timer_started_at == null &&
  s.actual_reps === s.target_reps && s.actual_weight === s.target_weight

// Each field without a target takes last time's value; a target always wins. Reps and weight are
// filled in as typed. Time and distance become the set's target, marked, because a filled value
// would be what a stopwatch counts on from.
function filled(s: types.ActiveSessionSet, from: types.LastSet, type: TrackingType): types.ActiveSessionSet {
  const inputs = setInputs(type)
  const out = { ...s }
  if (inputs.reps && !s.target_reps) out.actual_reps = from.reps
  if (inputs.weight && !s.target_weight) out.actual_weight = from.weight
  // One pair: a plan that names either has said what it wants of both (sessionSetEffort).
  if (!s.target_duration && !s.target_distance) {
    const duration = inputs.duration ? from.duration : 0
    const distance = inputs.distance ? from.distance : 0
    if (duration > 0) out.target_duration = duration
    if (distance > 0) out.target_distance = distance
    if (duration > 0 || distance > 0) out.target_from_last = true
  }
  return out
}

// Starts blank sets from last time.
export function fillFromLast(exercises: types.ActiveSessionExercise[], last: LastTimes): types.ActiveSessionExercise[] {
  return exercises.map((ex, exIdx) => {
    const type = trackingTypeOf(ex.exercise)
    const before = setsBefore(exercises, exIdx)
    return {
      ...ex,
      sets: ex.sets.map((s, i) => {
        const found = untouched(s) ? lastSetFor(last, ex.exercise_id, ex.sets, i, before) : null
        return found ? filled(s, found.set, type) : s
      }),
    }
  })
}

// The row as its plan alone would have made it.
const asPlanned = (s: types.ActiveSessionSet): types.ActiveSessionSet => ({
  ...planTarget(s), target_from_last: undefined, actual_reps: s.target_reps, actual_weight: s.target_weight,
})

// The row "Add set" appends. `copy` is made from `prev`, the row before it. While that one still
// holds exactly what last time filled in, the new one takes last time's set at its own position;
// once it has been changed, or past the end of last time, the copy stands.
export function addedSet(
  exercises: readonly types.ActiveSessionExercise[], exIdx: number,
  prev: types.ActiveSessionSet, copy: types.ActiveSessionSet, last: LastTimes,
): types.ActiveSessionSet {
  const ex = exercises[exIdx]
  const type = trackingTypeOf(ex.exercise)
  const before = setsBefore(exercises, exIdx)
  const was = lastSetFor(last, ex.exercise_id, ex.sets, ex.sets.indexOf(prev), before)
  const next = lastSetFor(last, ex.exercise_id, [...ex.sets, copy], ex.sets.length, before)
  if (!was || !next || next.past || prev.duration || prev.distance) return copy
  const expected = filled(asPlanned(prev), was.set, type)
  const same = (['actual_reps', 'actual_weight', 'target_duration', 'target_distance'] as const)
    .every((k) => expected[k] === prev[k])
  if (!same) return copy
  const fresh = filled(asPlanned(copy), next.set, type)
  const out = { ...copy }
  if (!copy.target_reps) out.actual_reps = fresh.actual_reps
  if (!copy.target_weight) out.actual_weight = fresh.actual_weight
  if (copy.target_from_last || (!copy.target_duration && !copy.target_distance)) {
    delete out.target_duration
    delete out.target_distance
    delete out.target_from_last
    if (fresh.target_from_last) {
      Object.assign(out, { target_from_last: true },
        fresh.target_duration && { target_duration: fresh.target_duration },
        fresh.target_distance && { target_distance: fresh.target_distance })
    }
  }
  return out
}

// What the boxes may show in grey: once a time or distance is logged, last time's other one will
// not be saved (sessionSetEffort), so it is not shown.
export const shownTarget = (s: types.ActiveSessionSet): types.ActiveSessionSet =>
  s.duration || s.distance ? planTarget(s) : s

// Whether ticking would save a weight or distance that was filled in and, with the unit unknown,
// never shown.
export const savesUnseenFigure = (s: types.ActiveSessionSet): boolean =>
  (s.actual_weight > 0 && !s.target_weight) ||
  (!!s.target_from_last && !!s.target_distance && !s.duration && !s.distance)

// The set's targets as the plan gave them, for a screen that says "Target".
export function planTarget(s: types.ActiveSessionSet): types.ActiveSessionSet {
  if (!s.target_from_last) return s
  const { target_duration: _time, target_distance: _distance, ...rest } = s
  return rest
}

// The one wording of it: the line under a set and what a screen reader says. Null when there is
// nothing to show, or when it would take a unit that is not known yet ('').
export function lastTimeWords(
  found: ReturnType<typeof lastSetFor>, opts: { unit: string; distanceUnit?: string; t: TFunction },
): { text: string; label: string } | null {
  if (!found) return null
  const { time, set } = found
  const distanceUnit = opts.distanceUnit ?? opts.unit
  if ((!opts.unit && set.weight > 0) || (!distanceUnit && set.distance > 0)) return null
  const value = formatSet(set, opts)
  return {
    text: opts.t('workouts.lastTime.line', { value }),
    label: opts.t('workouts.lastTime.label', { value, date: formatDayInYear(workoutDay(time)) }),
  }
}
