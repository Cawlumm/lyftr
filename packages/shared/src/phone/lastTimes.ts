// GET exercises/last-sets (backend/stores/last_sets.go). One workout's sets are picked by
// lastSets.ts's lastTimesOfPayload; this takes each exercise's from the newest workout that has any.
// The answers both must give are in cases/lastTimes.json: change a rule there first.

import './marker'
import type { LastTime, Workout } from '../types'
import { lastTimesOfPayload } from '../utils/lastSets'
import { blocksOf, oldestFirst, setsOf, utcInstant } from './workoutDocs'

export function lastTimes(workouts: readonly Workout[], userId: number): { user_id: number; exercises: LastTime[] } {
  const held = new Map<number, LastTime>()
  for (const w of [...workouts].sort((a, b) => oldestFirst(b, a))) {
    const payload = {
      started_at: utcInstant(w.started_at),
      tz_offset_minutes: w.tz_offset_minutes,
      exercises: blocksOf(w).map((block) => ({ exercise_id: block.exercise_id, sets: setsOf(block) })),
    }
    for (const time of lastTimesOfPayload(payload, w.id)) {
      if (!held.has(time.exercise_id)) held.set(time.exercise_id, time)
    }
  }
  return { user_id: userId, exercises: [...held.values()].sort((a, b) => a.exercise_id - b.exercise_id) }
}
