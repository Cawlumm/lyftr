import type { TFunction } from 'i18next'
import type * as types from '../types'
import { formatDayInYear, workoutDay } from './dateUtils'
import { formatSet, setInputs, trackingTypeOf } from './trackingType'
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
export function lastTimesOfPayload(payload: Record<string, any>): types.LastTime[] {
  const byExercise = new Map<number, types.LastTime>()
  for (const ex of payload.exercises ?? []) {
    const sets: types.LastSet[] = (ex.sets ?? [])
      .filter((s: any) => !s.is_warmup && (s.reps > 0 || s.duration > 0 || s.distance > 0))
      .map((s: any) => ({ reps: s.reps ?? 0, weight: s.weight ?? 0, duration: s.duration ?? 0, distance: s.distance ?? 0 }))
    if (sets.length === 0) continue
    const held = byExercise.get(ex.exercise_id)
    if (held) held.sets = [...held.sets, ...sets]
    else byExercise.set(ex.exercise_id, {
      exercise_id: ex.exercise_id, started_at: payload.started_at, tz_offset_minutes: payload.tz_offset_minutes, sets,
    })
  }
  return [...byExercise.values()]
}

// Last time's set at a working set's position; past the end it is the last one. Warm-ups have none.
export function lastSetFor(
  last: LastTimes, exerciseId: number, sets: readonly { is_warmup?: boolean }[], setIdx: number,
): { time: types.LastTime; set: types.LastSet } | null {
  const time = last[exerciseId]
  const ordinal = setOrdinals([...sets])[setIdx]
  if (!time?.sets.length || !ordinal || ordinal.warmup) return null
  return { time, set: time.sets[Math.min(ordinal.ordinal, time.sets.length) - 1] }
}

// A set nothing has been done to since it was made from its target.
const untouched = (s: types.ActiveSessionSet) =>
  !s.completed && !s.duration && !s.distance && !s.rpe && s.timer_started_at == null &&
  s.actual_reps === s.target_reps && s.actual_weight === s.target_weight

// Starts blank sets from last time. Each field without a target takes last time's value; a target
// always wins. Reps and weight are filled in as typed. Time and distance become the set's target,
// marked, because a filled value would be what a stopwatch counts on from.
export function fillFromLast(exercises: types.ActiveSessionExercise[], last: LastTimes): types.ActiveSessionExercise[] {
  return exercises.map((ex) => {
    const inputs = setInputs(trackingTypeOf(ex.exercise))
    return {
      ...ex,
      sets: ex.sets.map((s, i) => {
        const found = untouched(s) ? lastSetFor(last, ex.exercise_id, ex.sets, i) : null
        if (!found) return s
        const out = { ...s }
        if (inputs.reps && !s.target_reps) out.actual_reps = found.set.reps
        if (inputs.weight && !s.target_weight) out.actual_weight = found.set.weight
        // One pair: a plan that names either has said what it wants of both (sessionSetEffort).
        if (!s.target_duration && !s.target_distance) {
          const duration = inputs.duration ? found.set.duration : 0
          const distance = inputs.distance ? found.set.distance : 0
          if (duration > 0) out.target_duration = duration
          if (distance > 0) out.target_distance = distance
          if (duration > 0 || distance > 0) out.target_from_last = true
        }
        return out
      }),
    }
  })
}

// The set's targets as the plan gave them, for a screen that says "Target".
export function planTarget(s: types.ActiveSessionSet): types.ActiveSessionSet {
  if (!s.target_from_last) return s
  const { target_duration: _time, target_distance: _distance, ...rest } = s
  return rest
}

// The one wording of it: the line under a set and what a screen reader says. Null when there is
// nothing to show, or when it would take a unit that is not known yet ('').
export function lastTimeWords(
  found: ReturnType<typeof lastSetFor>, opts: { unit: string; t: TFunction },
): { text: string; label: string } | null {
  if (!found) return null
  const { time, set } = found
  if (!opts.unit && (set.weight > 0 || set.distance > 0)) return null
  const value = formatSet(set, opts)
  return {
    text: opts.t('workouts.lastTime.line', { value }),
    label: opts.t('workouts.lastTime.label', { value, date: formatDayInYear(workoutDay(time)) }),
  }
}
