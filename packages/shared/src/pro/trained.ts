// The workout list does not say which plan each workout was; the plan's rounds do.

import type { Workout } from '../types'
import type { Trained } from './types'

/** Ask the rounds request for this many: it answers 12 by default, fewer than a run can reach back. */
export const ROUNDS_ASKED = 52

interface Round {
  workouts: readonly { workout_id: number; program_day_id?: number | null }[]
}

export function trained(workouts: readonly Workout[], rounds: readonly Round[], programId: number): Trained[] {
  const mine = new Map(rounds.flatMap((r) => r.workouts.map((w) => [w.workout_id, w.program_day_id] as const)))
  return workouts.map((w) => (mine.has(w.id) ? { ...w, program_id: programId, program_day_id: mine.get(w.id) } : w))
}
