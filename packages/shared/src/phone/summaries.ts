// The server's workout summaries (backend/stores/workout_summaries.go): what a list draws a workout
// from, and which of its sets were bests when done. The answers both must give are in
// cases/workoutSummaries.json: change a rule there first.

import './marker'
import type { Exercise, Workout, WorkoutSummary } from '../types'
import { beatsSet } from '../utils/records'
import { trackingTypeOf } from '../utils/trackingType'
import { bestOf, blocksOf, isBodyweight, liftHistories, oldestFirst, ownDay, round2, setsOf, type Lift } from './workoutDocs'

/** GET /workouts leaves a workout's program out; the phone keeps it. */
export type StoredWorkout = Workout & { program_id?: number | null; program_day_id?: number | null }

export interface SummaryFilter {
  /** Own days, both inclusive. */
  from?: string
  to?: string
  /** Part of the name. */
  q?: string
  /** The cursor: the last workout shown, and its day, which stands in if it is gone. */
  before_id?: number
  before?: string
  limit?: number
  offset?: number
}

// SQLite's LOWER and LIKE: only ASCII is lowered in the name, and % and _ stand for anything.
const nameHolds = (name: string, q: string): boolean => {
  const pattern = q.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')
  return new RegExp(pattern, 'su').test(name.replace(/[A-Z]/g, (c) => c.toLowerCase()))
}

// The page's bests: a workout's best set of an exercise that beat that of every workout before it.
function addBests(page: Map<number, WorkoutSummary>, workouts: readonly Workout[], exercises: Iterable<number>): void {
  const histories = liftHistories(workouts)
  for (const id of exercises) {
    const { exercise, done } = histories.get(id)!
    let before: Lift | undefined
    let weighted = false
    let was = false
    for (const { workout, sets } of done) {
      weighted = weighted || sets.some((s) => s.weight > 0)
      // Bodyweight as it was known by this workout. When that changes, the two kinds of best do
      // not compare: it starts afresh.
      const bodyweight = isBodyweight(exercise.equipment, weighted)
      if (bodyweight !== was) {
        before = undefined
        was = bodyweight
      }
      const own = bestOf(sets, bodyweight)
      if (!own) continue
      const beat = !before || beatsSet(own, before, bodyweight)
      const summary = page.get(workout.id)
      if (before && beat && summary) {
        // The first set as good as the workout's best.
        const set = sets.find((s) => (bodyweight || s.weight > 0) && !beatsSet(own, s, bodyweight))!
        summary.bests.push({ exercise_id: id, name: exercise.name, set_id: set.id, weight: set.weight, reps: set.reps })
      }
      if (beat) before = own
    }
  }
}

function summaryOf(w: StoredWorkout, counted: Map<number, Exercise>): WorkoutSummary {
  const out: WorkoutSummary = {
    id: w.id, name: w.name, day: ownDay(w), duration: w.duration ?? 0,
    ...(w.program_id != null && { program_id: w.program_id }),
    ...(w.program_day_id != null && { program_day_id: w.program_day_id }),
    exercises: [], volume_lbs: 0, bests: [],
  }
  let seconds = 0
  let meters = 0
  for (const block of blocksOf(w)) {
    let row: WorkoutSummary['exercises'][number] | undefined
    for (const s of setsOf(block)) {
      if (s.is_warmup) continue
      // A distance is what the set holds, so it stays cardio when the exercise's type changes.
      if (trackingTypeOf(block.exercise) !== 'distance_time' && !s.distance) {
        if (!row) out.exercises.push((row = { exercise_id: block.exercise_id, sets: 0 }))
        row.sets += 1
      } else {
        seconds += s.duration ?? 0
        meters += s.distance ?? 0
      }
      if (!(s.reps >= 1)) continue
      out.volume_lbs += (s.weight ?? 0) * s.reps
      counted.set(block.exercise_id, block.exercise)
    }
  }
  out.volume_lbs = round2(out.volume_lbs)
  if (seconds) out.cardio_seconds = seconds
  if (meters) out.cardio_meters = meters
  return out
}

// `page` in the list's order; `all` is every workout, which the bests are measured against.
function summarise(page: readonly StoredWorkout[], all: readonly Workout[]): WorkoutSummary[] {
  const counted = new Map<number, Exercise>()
  // The server reads a page's sets by workout number, which orders the bests within a workout.
  const byId = new Map([...page].sort((a, b) => a.id - b.id).map((w) => [w.id, summaryOf(w, counted)]))
  addBests(byId, all, counted.keys())
  return page.map((w) => byId.get(w.id)!)
}

/** GET workouts/summaries: newest first, 50 unless asked, 400 at most. */
export function workoutSummaries(workouts: readonly StoredWorkout[], filter: SummaryFilter = {}): WorkoutSummary[] {
  const { from, to, q, before, before_id: beforeId, limit = 50, offset = 0 } = filter
  const cursor = beforeId ? workouts.find((w) => w.id === beforeId) : undefined
  const inside = workouts.filter((w) => {
    const day = ownDay(w)
    if ((from && day < from) || (to && day > to) || (q && !nameHolds(w.name, q))) return false
    if (cursor) return oldestFirst(w, cursor) < 0
    if (beforeId) return day <= (before ?? '')
    return !before || day < before
  })
  const size = limit > 0 ? Math.min(limit, 400) : 50
  const start = Math.max(0, offset)
  return summarise(inside.sort((a, b) => oldestFirst(b, a)).slice(start, start + size), workouts)
}

/** GET workouts/:id/summary; null for one that is not there. */
export function workoutSummary(workouts: readonly StoredWorkout[], id: number): WorkoutSummary | null {
  const workout = workouts.find((w) => w.id === id)
  return workout ? summarise([workout], workouts)[0] : null
}
