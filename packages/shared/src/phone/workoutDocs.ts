// How the server reads a finished workout, for the rules that walk a list of them: its own day,
// the order of workouts, blocks and sets, and which set of several is the best.

import './marker'
import type { Exercise, Set as LoggedSet, Workout, WorkoutExercise } from '../types'
import { workoutDay } from '../utils/dateUtils'
import { bestOf, canBeBest, isBodyweight } from '../utils/records'
import { countsForWeightStats } from '../utils/trackingType'

/** A workout's day by its own offset, UTC without one. Never the reader's zone. */
export const ownDay = (w: { started_at: string; tz_offset_minutes?: number }): string =>
  workoutDay({ started_at: w.started_at, tz_offset_minutes: w.tz_offset_minutes ?? 0 })

export const oldestFirst = (a: Workout, b: Workout): number =>
  Date.parse(a.started_at) - Date.parse(b.started_at) || a.id - b.id

export const blocksOf = (w: Workout): WorkoutExercise[] =>
  [...(w.exercises ?? [])].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || (a.id ?? 0) - (b.id ?? 0))

export const setsOf = (block: WorkoutExercise): LoggedSet[] =>
  [...(block.sets ?? [])].sort((a, b) => a.set_number - b.set_number || (a.id ?? 0) - (b.id ?? 0))

export interface Lift { id: number; weight: number; reps: number }

export interface Done { workout: Workout; sets: Lift[] }

export interface LiftHistory {
  /** As the newest workout carries it. */
  exercise: Exercise
  /** The workouts with a counted set of it, oldest first. Two blocks are one. */
  done: Done[]
}

/** Every exercise's counted sets (no warm-ups, at least one rep), oldest workout first. */
export function liftHistories(workouts: readonly Workout[]): Map<number, LiftHistory> {
  const out = new Map<number, LiftHistory>()
  for (const workout of [...workouts].sort(oldestFirst)) {
    for (const block of blocksOf(workout)) {
      const sets = setsOf(block)
        .filter(countsForWeightStats)
        .map((s) => ({ id: s.id ?? 0, weight: s.weight ?? 0, reps: s.reps }))
      if (!sets.length) continue
      let held = out.get(block.exercise_id)
      if (!held) out.set(block.exercise_id, (held = { exercise: block.exercise, done: [] }))
      held.exercise = block.exercise
      const last = held.done[held.done.length - 1]
      if (last?.workout === workout) last.sets.push(...sets)
      else held.done.push({ workout, sets })
    }
  }
  return out
}

export { bestOf, canBeBest, isBodyweight }

export const round2 = (v: number): number => Math.round(v * 100) / 100

/** An instant as the server writes it: UTC, with no zeros at the end of a fraction. */
export const utcInstant = (iso: string | number): string =>
  new Date(iso).toISOString().replace(/0+Z$/, 'Z').replace('.Z', 'Z')
