// One exercise's page (backend/stores/exercise_history.go): the summary with its records, the
// progress line and the list of workouts. The answers both must give are in
// cases/exerciseHistory.json: change a rule there first.

import './marker'
import type {
  Exercise, ExerciseBest, ExerciseProgress, ExerciseProgressPoint, ExerciseRecord, ExerciseSummary,
  ExerciseWorkoutEntry, Workout,
} from '../types'
import { addDays } from '../utils/dateUtils'
import { beatsSet, rankSet } from '../utils/records'
import { mondayOf } from '../utils/training'
import { isBodyweight, liftHistories, ownDay, round2, utcInstant, type Lift } from './workoutDocs'

const RECORD_REPS = [1, 3, 5, 8, 10, 12]
const MAX_POINTS = 150

type ExerciseKey = Pick<Exercise, 'id' | 'equipment'>

interface Session {
  id: number
  name: string
  at: { started_at: string; tz_offset_minutes?: number }
  day: string
  sets: Lift[]
}

function sessionsOf(workouts: readonly Workout[], exercise: ExerciseKey): { sessions: Session[]; bodyweight: boolean } {
  const done = liftHistories(workouts).get(exercise.id)?.done ?? []
  const sessions = done.map(({ workout: w, sets }) => ({
    id: w.id,
    name: w.name,
    at: {
      started_at: utcInstant(w.started_at),
      ...(w.tz_offset_minutes != null && { tz_offset_minutes: w.tz_offset_minutes }),
    },
    day: ownDay(w),
    sets,
  }))
  // No history says nothing.
  const weighted = !sessions.length || sessions.some((s) => s.sets.some((set) => set.weight > 0))
  return { sessions, bodyweight: isBodyweight(exercise.equipment, weighted) }
}

const history = (sets: Lift[]) => sets.map(({ weight, reps }) => ({ weight, reps }))
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** A set's estimated single, when it has one. */
const estimate = (s: Lift): number | null => {
  const rank = rankSet(s, false)
  return s.weight > 0 && rank[0] === 1 ? rank[1] : null
}

function rollups(sessions: readonly Session[], bodyweight: boolean) {
  const latest = sessions[sessions.length - 1]
  const isNew = (s: Session) => sessions.length >= 2 && s === latest
  const ids = new Set<number>()

  let best: { set: Lift; in: Session } | undefined
  for (const s of sessions) {
    for (const set of s.sets) {
      if (!bodyweight && !(set.weight > 0)) continue
      if (!best || beatsSet(set, best.set, bodyweight)) best = { set, in: s }
    }
  }
  const bestSet = best ? { weight: best.set.weight, reps: best.set.reps, workout_id: best.in.id, ...best.in.at } : null

  if (bodyweight) {
    // The first time a value was reached holds it.
    const most = (value: (s: Session) => number): ExerciseBest | null => {
      let top: { value: number; in: Session } | undefined
      for (const s of sessions) {
        const v = value(s)
        if (v > (top?.value ?? 0)) top = { value: v, in: s }
      }
      if (!top) return null
      ids.add(top.in.id)
      return { value: top.value, workout_id: top.in.id, ...top.in.at, is_new: isNew(top.in) }
    }
    return {
      ids, bestSet, est1rm: null, records: [] as ExerciseRecord[],
      bodyweightRecords: {
        best_reps: most((s) => Math.max(...s.sets.map((set) => set.reps))),
        best_total_reps: most((s) => sum(s.sets.map((set) => set.reps))),
        max_added: most((s) => Math.max(...s.sets.map((set) => set.weight))),
      },
    }
  }

  const records = RECORD_REPS.map((reps): ExerciseRecord => {
    let top: { weight: number; in: Session } | undefined
    for (const s of sessions) {
      for (const set of s.sets) {
        // Heavier by more than the rounding of a converted weight.
        if (set.weight > 0 && set.reps >= reps && (!top || set.weight > top.weight + 0.005)) top = { weight: set.weight, in: s }
      }
    }
    if (!top) return { reps, weight: null, workout_id: null, started_at: null, is_new: false }
    ids.add(top.in.id)
    return { reps, weight: top.weight, workout_id: top.in.id, ...top.in.at, is_new: isNew(top.in) }
  })
  const single = best ? estimate(best.set) : null
  if (best && single !== null) ids.add(best.in.id)
  return { ids, bestSet, est1rm: single === null ? null : round2(single), records, bodyweightRecords: null }
}

const entryOf = (s: Session, records: ReadonlySet<number>): ExerciseWorkoutEntry =>
  ({ workout_id: s.id, name: s.name, ...s.at, sets: history(s.sets), is_record: records.has(s.id) })

/** GET exercises/:id/summary. `today` is the reader's day, which the range counts run back from. */
export function exerciseSummary(workouts: readonly Workout[], exercise: ExerciseKey, today: string): ExerciseSummary {
  const { sessions, bodyweight } = sessionsOf(workouts, exercise)
  const { ids, bestSet, est1rm, records, bodyweightRecords } = rollups(sessions, bodyweight)
  const recent = sessions.slice(-3).reverse().map((s) => entryOf(s, ids))
  const since = (days: number) => sessions.filter((s) => s.day >= addDays(today, -days)).length
  return {
    workouts: sessions.length,
    bodyweight,
    last: recent[0] ?? null,
    best_set: bestSet,
    est_1rm: est1rm,
    records,
    bodyweight_records: bodyweightRecords,
    recent,
    record_workout_ids: [...ids].sort((a, b) => a - b),
    range_counts: { '30': since(30), '90': since(90), '365': since(365), all: sessions.length },
  }
}

/** GET exercises/:id/workouts: newest first, 20 unless asked, 50 at most. */
export function exerciseWorkouts(
  workouts: readonly Workout[], exercise: ExerciseKey, offset = 0, limit = 20,
): ExerciseWorkoutEntry[] {
  const { sessions, bodyweight } = sessionsOf(workouts, exercise)
  const { ids } = rollups(sessions, bodyweight)
  const size = limit >= 1 && limit <= 50 ? limit : 20
  const start = Math.max(0, offset)
  return [...sessions].reverse().slice(start, start + size).map((s) => entryOf(s, ids))
}

function metricsOf({ sets }: Session, bodyweight: boolean) {
  const heaviest = Math.max(0, ...sets.map((s) => s.weight))
  const estimates = bodyweight ? [] : sets.map(estimate).filter((e) => e !== null).map((e) => round2(e!))
  return {
    est_1rm: estimates.length ? Math.max(...estimates) : null,
    max_weight: bodyweight ? 0 : heaviest,
    volume: round2(sum(sets.map((s) => s.weight * s.reps))),
    best_reps: Math.max(0, ...sets.map((s) => s.reps)),
    total_reps: sum(sets.map((s) => s.reps)),
    max_added: bodyweight ? heaviest : 0,
  }
}

type Metrics = ReturnType<typeof metricsOf>

const larger = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b))

/**
 * GET exercises/:id/progress: a point a workout, or a week, then a month, past 150 of them.
 * `days` back from `today` is the range; records are judged over all of history.
 */
export function exerciseProgress(
  workouts: readonly Workout[], exercise: ExerciseKey, today: string, days?: number,
): ExerciseProgress {
  const { sessions, bodyweight } = sessionsOf(workouts, exercise)
  const { ids } = rollups(sessions, bodyweight)
  const latest = sessions[sessions.length - 1]
  const out: ExerciseProgress = {
    bucket: 'workout',
    points: [],
    last_started_at: latest?.at.started_at ?? null,
    ...(latest?.at.tz_offset_minutes != null && { last_tz_offset_minutes: latest.at.tz_offset_minutes }),
  }
  const since = days && days >= 1 && days <= 3650 ? addDays(today, -days) : ''
  const inside = sessions.filter((s) => !since || s.day >= since)
  const point = (s: Session, m: Metrics, record: boolean, count: number): ExerciseProgressPoint =>
    ({ workout_id: s.id, name: s.name, ...s.at, sets: history(s.sets), ...m, is_record: record, count })

  if (inside.length <= MAX_POINTS) {
    out.points = inside.map((s) => point(s, metricsOf(s, bodyweight), ids.has(s.id), 1))
    return out
  }
  const group = (key: (s: Session) => string) => {
    const groups = new Map<string, Session[]>()
    for (const s of inside) groups.set(key(s), [...(groups.get(key(s)) ?? []), s])
    return [...groups].sort(([a], [b]) => a.localeCompare(b))
  }
  out.bucket = 'week'
  let buckets = group((s) => mondayOf(s.day))
  if (buckets.length > MAX_POINTS) {
    out.bucket = 'month'
    buckets = group((s) => `${s.day.slice(0, 7)}-01`)
  }
  const primary = (m: Metrics) => (bodyweight ? m.best_reps : m.est_1rm ?? m.max_weight)
  out.points = buckets.map(([day, all]) => {
    const measured = all.map((s) => ({ s, m: metricsOf(s, bodyweight) }))
    // The bucket is drawn as its best workout, with the best of each measure.
    const shown = measured.reduce((a, b) => (primary(b.m) > primary(a.m) ? b : a))
    const top = measured.map((x) => x.m).reduce((a, b) => ({
      est_1rm: larger(a.est_1rm, b.est_1rm),
      max_weight: Math.max(a.max_weight, b.max_weight),
      volume: Math.max(a.volume, b.volume),
      best_reps: Math.max(a.best_reps, b.best_reps),
      total_reps: Math.max(a.total_reps, b.total_reps),
      max_added: Math.max(a.max_added, b.max_added),
    }))
    return { ...point(shown.s, top, all.some((s) => ids.has(s.id)), all.length), bucket_day: day }
  })
  return out
}
