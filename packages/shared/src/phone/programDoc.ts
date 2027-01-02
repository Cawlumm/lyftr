// A program as the phone stores it: the API's shape, plus what the server keeps out of sight so that
// Undo can give back exactly what was there (backend/stores/program_removed.go), and the view of it
// that the API answers.
import './marker'
import type { Exercise, Program, ProgramDay, ProgramExercise, ProgramSet } from '../types'
import { programRound, type RoundWorkout } from './nextDay'

/** One exercise of a day. Its place is its place in the list. */
export interface ProgramRow {
  id: number
  exercise_id: number
  notes: string
  rest_seconds: number
  superset_group: number | null
  client_id?: string
  sets: ProgramSet[]
}

/** A row marked as removed. `at` is its place among the rows that were there then. */
export interface RemovedRow extends ProgramRow {
  removed_at: string
  at: number
  /** The rows it shared a superset with. */
  removed_with: number[]
}

export interface DayDoc {
  id: number
  name: string
  is_rest_day: boolean
  client_id?: string
  /** Kept while the day rests, and not shown. */
  exercises: ProgramRow[]
  removed: RemovedRow[]
}

export interface RemovedDay extends DayDoc {
  removed_at: string
  at: number
}

export interface ProgramDoc {
  id: number
  name: string
  notes: string
  created_at: string
  days: DayDoc[]
  removed_days: RemovedDay[]
  /**
   * client_ids of rows gone for good: a retried add must not bring them back, to this program or
   * another of the person's.
   */
  gone_client_ids: string[]
  /** A starter plan, which the routine limit does not count. */
  starter?: boolean
}

/** The last removed first, which is the order removals are undone in. */
export const lastRemovedFirst = <T extends { id: number; removed_at: string }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => Date.parse(b.removed_at) - Date.parse(a.removed_at) || b.id - a.id)

/** Puts the removed ids back among the live ones, each where it was among those there then. */
export function putBack(live: number[], removed: { id: number; at: number; removed_at: string }[]): number[] {
  const out = [...live]
  for (const r of lastRemovedFirst(removed)) out.splice(Math.min(r.at, out.length), 0, r.id)
  return out
}

export function dayView(day: DayDoc, programId: number, index: number, exerciseOf: (id: number) => Exercise): ProgramDay {
  return {
    id: day.id,
    program_id: programId,
    order_index: index,
    is_rest_day: day.is_rest_day,
    name: day.name,
    ...(day.client_id && { client_id: day.client_id }),
    exercises: day.is_rest_day ? [] : day.exercises.map((row, i): ProgramExercise => ({
      ...row,
      program_day_id: day.id,
      order_index: i,
      exercise: exerciseOf(row.exercise_id),
      sets: row.sets.map((s) => ({ ...s })),
    })),
  }
}

/** What GET /programs/:id answers. */
export function programView(program: ProgramDoc, workouts: RoundWorkout[], exerciseOf: (id: number) => Exercise): Program {
  return {
    id: program.id,
    name: program.name,
    notes: program.notes,
    created_at: program.created_at,
    days: program.days.map((d, i) => dayView(d, program.id, i, exerciseOf)),
    ...programRound(program, workouts),
  }
}
