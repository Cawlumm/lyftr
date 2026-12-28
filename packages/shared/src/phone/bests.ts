// GET stats/bests (backend/stores/best_sets.go), worked out by training.ts's bestsFromWorkouts: this
// hands it the workouts as the server reads them. The answers both must give are in
// cases/bests.json: change a rule there first.

import './marker'
import type { BestsAnswer, Workout } from '../types'
import { bestsFromWorkouts } from '../utils/training'
import { blocksOf, oldestFirst, setsOf } from './workoutDocs'

export function bestsOn(workouts: readonly Workout[], date: string, userId: number): BestsAnswer {
  const asServer = workouts.map((w) => ({
    ...w,
    tz_offset_minutes: w.tz_offset_minutes ?? 0,
    exercises: blocksOf(w).map((block) => ({
      ...block,
      sets: setsOf(block),
      // Every set with reps counts, whatever the exercise asks for now. The server leaves a false is_custom out.
      exercise: { ...block.exercise, tracking_type: undefined, is_custom: block.exercise?.is_custom || undefined },
    })),
  }))
  return { user_id: userId, date, exercises: bestsFromWorkouts(asServer, date, oldestFirst) }
}
