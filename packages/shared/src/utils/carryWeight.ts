import type { ActiveSessionExercise, ActiveSessionSet } from '../types'
import { fitsReps } from './lastSets'
import { setInputs, trackingTypeOf } from './trackingType'

// A weight typed into one set is also for the sets still to come that had the same one. The rule:
//
//   A following set has the typed weight while its reps fit the reps the typed set says now, or while that
//   weight is lower than its own; else it has its own, which is what it held before the typing.
//
// Its own comes down with a lower weight once that one is typed to its end (`settled`), so a weight put right
// never comes back. The set is judged again at every change of the typed set, so the
// order in which weight and reps are typed makes no difference.

/** Weights closer than this are the same weight: half the finest step either unit shows. */
const SAME_LBS = 0.05
const same = (a: number, b: number) => Math.abs(a - b) < SAME_LBS
// An empty weight stands for its target, so two empty sets are alike only if their targets are.
const sameLoad = (a: ActiveSessionSet, b: ActiveSessionSet) =>
  same(a.actual_weight, b.actual_weight) && (a.actual_weight > 0 || same(a.target_weight, b.target_weight))
// What the set was lifted for: its reps now, also when changed by hand.
const reps = (s: ActiveSessionSet) => s.actual_reps || s.target_reps
const open = (s: ActiveSessionSet) => !s.completed && !s.is_warmup
// The store gives every set one before it asks.
const id = (s: ActiveSessionSet) => s.uid ?? ''

interface Follower { own: number; given: number }
interface Run {
  /** By uid. Chosen at the first key: typing 1, 18, 185 does not pick up a set that is 18 on the way. */
  followers: Map<string, Follower>
  /** Every set there was, so that one added since is told from one left out. */
  known: Set<string>
  /** The weight there now is typed to its end: what comes next is another. */
  settled: boolean
}

/** The numbers of a workout's sets as they are typed. One per session store; kept in memory only. */
export function createCarry() {
  // By the uid of the set typed into; one for each exercise.
  const runs = new Map<string, Run>()

  /** A number is begun anew, or left: 1 and 13 on the way to 130 are not weights anybody meant. */
  const settle = () => { for (const run of runs.values()) run.settled = true }

  const change = (row: ActiveSessionExercise, setIdx: number, field: string, val: number): ActiveSessionSet[] => {
    const before = row.sets[setIdx]
    const typed: ActiveSessionSet = { ...before, [field]: val }
    const inputs = setInputs(trackingTypeOf(row.exercise))
    const sets = row.sets.map((s, j) => (j === setIdx ? typed : s))
    const weighs = field === 'actual_weight' && inputs.weight

    // Changed by hand, or typed into itself: it no longer follows another.
    for (const s of row.sets) {
      if (id(s) === id(before)) continue
      if (weighs) runs.delete(id(s))
      else runs.get(id(s))?.followers.delete(id(before))
    }
    // A set already logged corrects the ones to come, until a later one is logged: they follow that one.
    const leads = !typed.is_warmup && !(typed.completed && row.sets.some((s, j) => j > setIdx && s.completed && !s.is_warmup))
    if (!leads) {
      runs.delete(id(before))
      return sets
    }
    let run = runs.get(id(before))
    if (!run) {
      if (!weighs) return sets
      run = { followers: new Map(), known: new Set(row.sets.map(id)), settled: false }
      row.sets.forEach((s, j) => { if (j > setIdx && open(s) && sameLoad(s, before)) run!.followers.set(id(s), { own: s.actual_weight, given: s.actual_weight }) })
      runs.set(id(before), run)
    }
    const { followers, known } = run
    // A set added since is a copy of the one above it, and follows as that one does.
    row.sets.forEach((s, j) => {
      if (known.has(id(s))) return
      known.add(id(s))
      const above = row.sets[j - 1]
      const like = above && (above === before ? { own: 0, given: before.actual_weight } : followers.get(id(above)))
      if (j > setIdx && like && same(s.actual_weight, like.given)) followers.set(id(s), { ...like })
    })

    const { settled } = run
    run.settled = !weighs
    return sets.map((s, j) => {
      const f = j > setIdx ? followers.get(id(s)) : undefined
      if (!f || !open(s) || !same(s.actual_weight, f.given)) return s
      if (settled && (f.given || s.target_weight) < (f.own || s.target_weight)) f.own = f.given
      const takes = !inputs.reps || fitsReps(reps(s), reps(typed)) || typed.actual_weight < (f.own || s.target_weight)
      f.given = takes ? typed.actual_weight : f.own
      return s.actual_weight === f.given ? s : { ...s, actual_weight: f.given }
    })
  }
  return { change, settle }
}
