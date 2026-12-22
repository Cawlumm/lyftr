import { workoutTitle } from './programUtils'
import type { Workout, WorkoutSummary } from '../types'
import type { LastTimes } from './lastSets'
import { addDays, workoutDay } from './dateUtils'
import { setInputs, trackingTypeOf } from './trackingType'
import { weekStartOf } from './weekPlan'

// What History and Plan draw a workout from: the server's summary, with the timed holds set apart
// from the sets that are a plate each.

export interface HistoryRow extends WorkoutSummary {
  /** Exercises that are held for a time: their sets are not plates. */
  holds: { exercise_id: number; sets: number }[]
}

/** The exercises whose last time was held for a time and counted no reps. */
export const holdExercises = (last: LastTimes): ReadonlySet<number> =>
  new Set(Object.values(last).filter((t) => t.sets.length > 0 && t.sets.every((s) => !(s.reps >= 1) && s.duration > 0)).map((t) => t.exercise_id))

export function historyRow(summary: WorkoutSummary, holds: ReadonlySet<number>): HistoryRow {
  return {
    ...summary,
    name: workoutTitle(summary),
    exercises: (summary.exercises ?? []).filter((e) => !holds.has(e.exercise_id)),
    holds: (summary.exercises ?? []).filter((e) => holds.has(e.exercise_id)),
    bests: summary.bests ?? [],
  }
}

/** A whole workout as a row: for a server without summaries, a search, and one still on the phone. */
export function rowOfWorkout(w: Workout): HistoryRow {
  const row: HistoryRow = {
    id: w.id, name: workoutTitle(w), day: workoutDay(w), duration: w.duration ?? 0,
    exercises: [], holds: [], volume_lbs: 0, cardio_seconds: 0, cardio_meters: 0, bests: [],
  }
  for (const ex of w.exercises ?? []) {
    const sets = (ex.sets ?? []).filter((s) => !s.is_warmup)
    if (!sets.length) continue
    // By what each set holds; the type speaks only for one that holds nothing yet.
    const type = setInputs(trackingTypeOf(ex.exercise))
    let plates = 0
    let holds = 0
    for (const s of sets) {
      row.volume_lbs += (s.weight || 0) * (s.reps || 0)
      if ((s.distance ?? 0) > 0 || (type.distance && !(s.reps >= 1))) {
        row.cardio_seconds! += s.duration || 0
        row.cardio_meters! += s.distance || 0
      } else if (!(s.reps >= 1) && ((s.duration ?? 0) > 0 || !type.reps)) holds += 1
      else plates += 1
    }
    if (plates) row.exercises.push({ exercise_id: ex.exercise_id, sets: plates })
    if (holds) row.holds.push({ exercise_id: ex.exercise_id, sets: holds })
  }
  return row
}

export interface HistoryWeek<T> {
  /** The week's Monday. */
  monday: string
  rows: T[]
}

/** Rows that are newest first, under the week of each one's own day. */
export function historyWeeks<T extends { day: string }>(rows: T[]): HistoryWeek<T>[] {
  const weeks: HistoryWeek<T>[] = []
  for (const row of rows) {
    const monday = weekStartOf(row.day)
    const last = weeks[weeks.length - 1]
    if (last?.monday === monday) last.rows.push(row)
    else weeks.push({ monday, rows: [row] })
  }
  return weeks
}

/** A month (YYYY-MM) as a calendar that starts on Monday: null fills the days before the first. */
export function monthCells(month: string): (string | null)[] {
  const first = `${month}-01`
  const lead = Math.round((Date.parse(first) - Date.parse(weekStartOf(first))) / 86_400_000)
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let day = first; day.startsWith(month); day = addDays(day, 1)) cells.push(day)
  return cells
}

/** The month before a month, both YYYY-MM. */
export const monthBefore = (month: string): string => addDays(`${month}-01`, -1).slice(0, 7)
