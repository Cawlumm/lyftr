import type { ActiveSessionExercise } from '../types'
import { exerciseVolume } from './workout'
import { displayVolume } from './weight'
import { sessionProgress } from './workoutSets'

export interface FinishSummary {
  minutes: number
  sets: number
  /** In the user's unit, whole number; 0 when no completed set carries reps x weight. */
  volume: number
}

// What the finish sheet says about the session so far: working sets ticked (the same count the
// header shows) and the volume the saved workout will carry (only sets that count for weight
// stats). Null when no working set is done, warm-ups-only sessions included on purpose (their
// sheet says the warm-ups are saved), so the sheet has no line to show.
export function finishSummary(exercises: ActiveSessionExercise[], unit: string, elapsedSeconds: number): FinishSummary | null {
  const { done } = sessionProgress(exercises)
  if (done === 0) return null
  const lbs = exercises.reduce(
    (total, ex) =>
      total +
      exerciseVolume(
        ex.sets.filter((s) => s.completed).map((s) => ({ reps: s.actual_reps, weight: s.actual_weight, is_warmup: s.is_warmup }) as never),
      ),
    0,
  )
  return { minutes: Math.round(Math.max(0, elapsedSeconds) / 60), sets: done, volume: displayVolume(lbs, unit) }
}
