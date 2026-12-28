import type { ActiveSession, ActiveSessionExercise, ActiveSessionSet, ExerciseSummary } from '../types'
import { isBodyOnly } from './liftPicture'
import { countsForWeightStats, setInputs, trackingTypeOf } from './trackingType'

// "Best" is the history page's Best set, which the server defines (rollups in
// backend/stores/exercise_history.go): the highest estimated 1RM (Epley, up to 12 reps), or with
// no such set the heaviest, then most reps; for bodyweight the most reps, then the most added.
// This is its twin for a set the server has not seen yet, as countsForWeightStats is for counting.
const EPLEY_MAX_REPS = 12
const epley = (weight: number, reps: number) => (reps <= 1 ? weight : weight * (1 + reps / 30))

export type BestAnswer = 'best' | 'no' | 'unknown'
export type KnownBest = Pick<ExerciseSummary, 'bodyweight'> & { best_set: (Pick<NonNullable<ExerciseSummary['best_set']>, 'weight' | 'reps'> & Partial<NonNullable<ExerciseSummary['best_set']>>) | null }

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

/** The equipment says so, or no set ever carried a weight. */
export const isBodyweight = (equipment: string | undefined, weighted: boolean): boolean =>
  isBodyOnly(equipment) || !weighted

/** The set can be a best: a weighted exercise's needs a weight. */
export const canBeBest = (s: Lift, bodyweight: boolean): boolean => bodyweight || s.weight > 0

/** The best of the sets that can be one; of two equal the first. */
export const bestOf = <T extends Lift>(sets: readonly T[], bodyweight: boolean): T | undefined =>
  sets.reduce<T | undefined>((a, b) => (canBeBest(b, bodyweight) && (!a || beatsSet(b, a, bodyweight)) ? b : a), undefined)

/**
 * The one rule of a new best (the server's, workout_summaries.go), for one exercise: the times a
 * workout's best set beat that of every workout before it. The first time is not one. `done` holds
 * each workout's counted sets, oldest first; `at` is the workout's place in it.
 */
export function bestsPassed<T extends Lift>(
  done: readonly { sets: readonly T[] }[], equipment: string | undefined,
): { at: number; set: T }[] {
  const found: { at: number; set: T }[] = []
  let before: T | undefined
  let weighted = false
  let was = false
  done.forEach(({ sets }, at) => {
    weighted = weighted || sets.some((s) => s.weight > 0)
    // Bodyweight as it was known by this workout. When that changes, the two kinds of best do not
    // compare: it starts afresh.
    const bodyweight = isBodyweight(equipment, weighted)
    if (bodyweight !== was) {
      before = undefined
      was = bodyweight
    }
    const own = bestOf(sets, bodyweight)
    if (!own) return
    const beat = !before || beatsSet(own, before, bodyweight)
    // Named is the first set as good as the workout's best, which may be a hair under it.
    if (before && beat) found.push({ at, set: sets.find((s) => canBeBest(s, bodyweight) && !beatsSet(own, s, bodyweight))! })
    if (beat) before = own
  })
  return found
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

// The sets of the running workout that are marked as a new best, as "exIdx:setIdx": for each
// exercise the first one ticked, in the order ticked, that beats what was held before today. So an
// exercise has at most one, and it is the same one however often it is asked. Nothing held for an
// exercise, or no history of it, marks nothing: a first time is not a record.
export function newBestSets(
  session: Pick<ActiveSession, 'exercises' | 'logged'>,
  known: (exerciseId: number) => KnownBest | undefined | null,
): Set<string> {
  const logged = session.logged ?? []
  const order = (s: ActiveSessionSet) => {
    const at = s.log_id ? logged.indexOf(s.log_id) : -1
    return at < 0 ? logged.length : at
  }
  const first = new Map<number, { key: string; at: number }>()
  session.exercises.forEach((row, exIdx) => {
    const held = known(row.exercise_id)
    const best = held?.best_set
    const inputs = setInputs(trackingTypeOf(row.exercise))
    if (!held || !best || !inputs.reps) return
    row.sets.forEach((s, setIdx) => {
      const lift = liftOf(s)
      if (!s.completed || !countsForWeightStats({ reps: lift.reps, is_warmup: s.is_warmup })) return
      if (!held.bodyweight && lift.weight <= 0) return
      if (!beatsSet(lift, best, held.bodyweight)) return
      const at = order(s)
      const so = first.get(row.exercise_id)
      if (!so || at < so.at) first.set(row.exercise_id, { key: `${exIdx}:${setIdx}`, at })
    })
  })
  return new Set([...first.values()].map((f) => f.key))
}

export interface AgainstLast {
  /** Today's best working set of the exercise, as it will be saved. */
  top: { weight: number; reps: number }
  /** The last time's; absent when there is none to hold it against. */
  was?: { weight: number; reps: number }
}

// What a finished exercise is compared by: its best working set against last time's.
export function againstLast(row: ActiveSessionExercise, last?: readonly { weight: number; reps: number; is_warmup?: boolean }[]): AgainstLast | null {
  const inputs = setInputs(trackingTypeOf(row.exercise))
  if (!inputs.reps) return null
  const bodyweight = !inputs.weight
  const top = (lifts: Lift[]) => lifts.reduce<Lift | undefined>((a, b) => (!a || beatsSet(b, a, bodyweight) ? b : a), undefined)
  const counts = (reps: number, is_warmup?: boolean) => countsForWeightStats({ reps, is_warmup })
  const today = top(row.sets.filter((s) => s.completed && counts(liftOf(s).reps, s.is_warmup)).map(liftOf))
  if (!today) return null
  const was = top((last ?? []).filter((s) => counts(s.reps, s.is_warmup)).map((s) => ({ weight: s.weight, reps: s.reps })))
  return { top: today, ...(was && { was }) }
}
