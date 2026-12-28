// Suggested targets: staged when a workout from a program is saved, waiting on the sets until the
// person accepts or dismisses them. The server does the same (backend/stores/workout_progression.go,
// suggestTargetsTx and ResolveSuggestions), and cases/suggestedTargets.json holds both to it:
// change a rule there first.
import './marker'
import type { ProgressionResult, ProgramSet } from '../types'
import { progressedTarget } from './progressedTarget'
import type { ProgramDoc } from './programDoc'

export interface LoggedSet {
  weight: number
  reps: number
  is_warmup?: boolean
  /** The program set it came from. */
  program_set_id?: number
}

export interface LoggedExercise {
  exercise_id: number
  sets?: LoggedSet[]
}

const EPS = 1e-6

/** The heaviest working set so far, then the most reps. */
function priorBest(workouts: { exercises?: LoggedExercise[] }[], exerciseId: number): LoggedSet | undefined {
  let best: LoggedSet | undefined
  for (const w of workouts) {
    for (const ex of w.exercises ?? []) {
      if (ex.exercise_id !== exerciseId) continue
      for (const s of ex.sets ?? []) {
        if (s.is_warmup || !(s.weight > 0)) continue
        if (!best || s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps)) best = s
      }
    }
  }
  return best
}

function liveSet(program: ProgramDoc, setId: number): ProgramSet | undefined {
  for (const day of program.days) {
    if (day.is_rest_day) continue
    for (const row of day.exercises) {
      const found = row.sets.find((s) => s.id === setId)
      if (found) return found
    }
  }
  return undefined
}

/**
 * Stages a suggestion on each set of `program` the workout beat. `before` is every workout saved
 * earlier, which says what counts as a new best. `program` is the one the workout names, or
 * undefined when the person has none under that id. A set whose plan has no weight is not asked
 * about: the weight lifted becomes its target at once (`written` lists those, by set id), unless a
 * person took the weight away.
 */
export function stageSuggestions(
  program: ProgramDoc | undefined,
  before: { exercises?: LoggedExercise[] }[],
  saved: { program_id?: number | null; exercises?: LoggedExercise[] },
): { program: ProgramDoc | undefined; progression: ProgressionResult | null; written: number[] } {
  const written: number[] = []
  if (!program || program.id !== saved.program_id) return { program, progression: null, written }
  const next = JSON.parse(JSON.stringify(program)) as ProgramDoc
  let count = 0
  let anyPR = false
  for (const ex of saved.exercises ?? []) {
    const prior = priorBest(before, ex.exercise_id)
    for (const s of ex.sets ?? []) {
      if (s.program_set_id == null || s.is_warmup) continue
      const set = liveSet(next, s.program_set_id)
      if (!set) continue
      // A weight taken away by hand is left alone: there is no weight to go up from.
      if (!(set.target_weight > 0) && set.weight_cleared) continue
      if (!(set.target_weight > 0) && s.weight > 0) {
        set.target_weight = s.weight
        if (!(set.target_reps > 0)) set.target_reps = s.reps
        delete set.suggested_weight
        delete set.suggested_reps
        delete set.suggested_is_pr
        written.push(s.program_set_id)
        continue
      }
      // Against the pending suggestion where there is one, so a smaller beat cannot lower it.
      const result = progressedTarget(
        { weight: set.suggested_weight ?? set.target_weight, reps: set.suggested_reps ?? set.target_reps }, s,
      )
      if (!result.improved) continue
      const isPR = !prior || s.weight > prior.weight + EPS || (s.weight >= prior.weight - EPS && s.reps > prior.reps)
      set.suggested_weight = result.weight
      set.suggested_reps = result.reps
      if (isPR) set.suggested_is_pr = true
      else delete set.suggested_is_pr
      count++
      anyPR ||= isPR
    }
  }
  if (count === 0) return { program: written.length ? next : program, progression: null, written }
  return {
    program: next,
    progression: { program_id: next.id, program_name: next.name, count, ...(anyPR && { is_pr: true }) },
    written,
  }
}

/** POST /programs/:id/suggestions/resolve: accepting makes the suggestion the target. */
export function resolveSuggestions(program: ProgramDoc, accept: number[], dismiss: number[]): ProgramDoc {
  const next = JSON.parse(JSON.stringify(program)) as ProgramDoc
  // Sets out of sight (removed, or on a rest day) are answered for too.
  const sets = [...next.days, ...next.removed_days]
    .flatMap((d) => [...d.exercises, ...d.removed])
    .flatMap((r) => r.sets)
  for (const [ids, take] of [[accept, true], [dismiss, false]] as const) {
    for (const set of sets) {
      if (!ids.includes(set.id!)) continue
      if (take) {
        set.target_weight = set.suggested_weight ?? set.target_weight
        set.target_reps = set.suggested_reps ?? set.target_reps
      }
      delete set.suggested_weight
      delete set.suggested_reps
      delete set.suggested_is_pr
    }
  }
  return next
}
