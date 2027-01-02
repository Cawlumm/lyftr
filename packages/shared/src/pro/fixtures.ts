// Made-up programs and histories for the tests of this folder.

import type { Exercise, Program, ProgramDay, ProgramExercise, ProgramSet, WorkoutExercise } from '../types'
import bundled from '../../../../apps/app/assets/exercises.json'
import { addDays } from '../utils/dateUtils'
import { displayToLbs } from '../utils/weight'
import type { Gear, Trained } from './types'

export const kgGear: Gear = { weight_unit: 'kg' }
export const lbGear: Gear = { weight_unit: 'lbs' }
export const kg = (n: number): number => displayToLbs(n, 'kg')

/** A Monday. */
export const MONDAY = '2026-03-02'
export const day = (week: number, weekday = 0): string => addDays(MONDAY, week * 7 + weekday)

export const exercise = (id: number, muscle: string, equipment = 'barbell', extra: Partial<Exercise> = {}): Exercise => ({
  id, name: `Lift ${id}`, muscle_group: muscle, secondary_muscles: [], category: 'strength', equipment, description: '', ...extra,
})

let nextSet = 1000
export const sets = (count: number, reps: number, weight: number, extra: Partial<ProgramSet> = {}): ProgramSet[] =>
  Array.from({ length: count }, (_, i) => ({ id: nextSet++, set_number: i + 1, target_reps: reps, target_weight: weight, ...extra }))

export const lift = (e: Exercise, s: ProgramSet[], extra: Partial<ProgramExercise> = {}): ProgramExercise =>
  ({ id: e.id + 100, exercise_id: e.id, exercise: e, sets: s, rest_seconds: 90, ...extra })

export const programDay = (id: number, exercises: ProgramExercise[]): ProgramDay =>
  ({ id, order_index: id - 1, is_rest_day: false, name: `Day ${id}`, exercises })

export const program = (days: ProgramDay[], extra: Partial<Program> = {}): Program =>
  ({ id: 1, name: 'Plan', created_at: `${MONDAY}T00:00:00Z`, days, current_day_index: 0, done_day_ids: [], ...extra })

/** What was done of one exercise: [repetitions, weight in pounds] a set. */
export const done = (exerciseId: number, ...rows: [number, number][]): WorkoutExercise => ({
  exercise_id: exerciseId,
  exercise: exercise(exerciseId, 'chest'),
  sets: rows.map(([reps, weight], i) => ({ set_number: i + 1, reps, weight })),
})

export const times = (n: number, reps: number, weight: number): [number, number][] => Array.from({ length: n }, () => [reps, weight])

export const workout = (on: string, exercises: WorkoutExercise[], extra: Partial<Trained> = {}): Trained =>
  ({ started_at: `${on}T17:00:00Z`, tz_offset_minutes: 0, program_id: 1, program_day_id: 1, exercises, ...extra })

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

export { random } from './try/history'

/** The exercise list the app carries, as the phone would hand it to the rules. */
export const realCatalog = (): Exercise[] => bundled.exercises.map((e) => ({
  id: e.n, name: e.name, muscle_group: e.muscle_group, secondary_muscles: e.secondary_muscles,
  category: e.category, equipment: e.equipment, description: '', tracking_type: e.tracking_type,
}))
