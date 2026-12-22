import type { ActiveSessionExercise, ActiveSessionSet, ExerciseSummary } from '../types'
import { countsForWeightStats, setInputs, trackingTypeOf } from './trackingType'

// "Best" is the history page's Best set, which the server defines (rollups in
// backend/stores/exercise_history.go): the highest estimated 1RM (Epley, up to 12 reps), or with
// no such set the heaviest, then most reps; for bodyweight the most reps, then the most added.
// This is its twin for a set the server has not seen yet, as countsForWeightStats is for counting.
const EPLEY_MAX_REPS = 12
const epley = (weight: number, reps: number) => Math.round((reps <= 1 ? weight : weight * (1 + reps / 30)) * 100) / 100

export type BestAnswer = 'best' | 'no' | 'unknown'
export type KnownBest = Pick<ExerciseSummary, 'bodyweight' | 'best_set'>

interface Lift { weight: number; reps: number }

// As saved: an empty field on a ticked set means "did the target".
const liftOf = (s: ActiveSessionSet): Lift => ({ weight: s.actual_weight || s.target_weight, reps: s.actual_reps || s.target_reps })

// What Best set is chosen by, most telling first: a set with an estimate outranks one without.
export function rankSet({ weight, reps }: Lift, bodyweight: boolean): number[] {
  if (bodyweight) return [reps, weight]
  return weight > 0 && reps <= EPLEY_MAX_REPS ? [1, epley(weight, reps), weight] : [0, weight, reps]
}

export function beatsSet(a: Lift, b: Lift, bodyweight: boolean): boolean {
  const x = rankSet(a, bodyweight)
  const y = rankSet(b, bodyweight)
  const i = x.findIndex((n, k) => Math.abs(n - y[k]) > 0.005)
  return i >= 0 && x[i] > y[i]
}

// Is this set a new best for its exercise? `known` is the exercise's history summary as the phone
// holds it, undefined when it holds none. The session's other ticked sets count too, and equalling
// one is not new. Without a history to beat the answer is 'no' or 'unknown', never 'best'.
export function isBest(
  exercises: ActiveSessionExercise[], exIdx: number, setIdx: number, known?: KnownBest | null,
): BestAnswer {
  const row = exercises[exIdx]
  const set = row?.sets[setIdx]
  if (!row || !set) return 'unknown'
  const inputs = setInputs(trackingTypeOf(row.exercise))
  // No best is defined for a set without reps (a hold, a run).
  if (!inputs.reps) return 'unknown'
  const lift = liftOf(set)
  if (!countsForWeightStats({ reps: lift.reps, is_warmup: set.is_warmup })) return 'no'

  const bodyweight = known?.bodyweight ?? !inputs.weight
  // The history ignores a weighted exercise's set with no weight.
  if (!bodyweight && lift.weight <= 0) return 'no'
  const matched = exercises
    .filter((ex) => ex.exercise_id === row.exercise_id)
    .flatMap((ex) => ex.sets)
    .some((s) => s !== set && s.completed && countsForWeightStats({ reps: liftOf(s).reps, is_warmup: s.is_warmup }) && !beatsSet(lift, liftOf(s), bodyweight))
  if (matched) return 'no'
  if (!known?.best_set) return 'unknown'
  return beatsSet(lift, known.best_set, bodyweight) ? 'best' : 'no'
}
