import { groupOf, needsWeight, nextOpenExercise, nextOpenSet, trackingTypeOf, setInputs, totalRounds, type ActiveSessionExercise } from '@lyftr/shared'
import type { PlateColour } from './art'

// What the exercise page is about, worked out from the session alone, so the screen and the main
// button's press read the same answer from the newest state.

export interface Shown {
  /** -1: every set of this exercise is done. */
  setIdx: number
  /** A done set, picked by hand to be changed. */
  editing: boolean
}

export function shownSet(sets: { completed?: boolean }[], cursor: number, editing: number | null): Shown {
  if (editing != null && sets[editing]?.completed) return { setIdx: editing, editing: true }
  // The cursor wins, so a skipped warm-up is still reached by its plate.
  const at = sets[cursor] && !sets[cursor].completed ? cursor : nextOpenSet(sets)
  return { setIdx: at, editing: false }
}

export type Action = 'back' | 'next' | 'finish' | 'weight' | 'reps' | 'hold' | 'stop' | 'log'

/** `weightAsked`: the weight was asked for and this press goes on without one. */
export function actionFor(rows: ActiveSessionExercise[], exIdx: number, shown: Shown, weightAsked = false): Action {
  if (shown.editing) return 'back'
  const row = rows[exIdx]
  const set = row.sets[shown.setIdx]
  if (!set) return nextOpenExercise(rows, exIdx) >= 0 ? 'next' : 'finish'
  const inputs = setInputs(trackingTypeOf(row.exercise))
  if (set.timer_started_at != null) return 'stop'
  // Who logged a set without a weight is not asked at every set after it.
  const without = row.sets.some((s) => s.completed && !s.is_warmup && !(s.actual_weight > 0) && !(s.target_weight > 0))
  if (!weightAsked && !without && needsWeight(row.exercise) && !(set.actual_weight > 0) && !(set.target_weight > 0)) return 'weight'
  // A set of no reps is not a set: there is nothing to save.
  if (inputs.reps && !(set.actual_reps > 0) && !(set.target_reps > 0)) return 'reps'
  // A hold is timed by pressing; one already typed or stepped is only logged.
  if (inputs.duration && !inputs.distance && !set.duration) return 'hold'
  return 'log'
}

/** A member's letter inside its superset, A first; absent outside one. */
export function memberTag(rows: ActiveSessionExercise[], exIdx: number): string | undefined {
  const g = groupOf(rows, exIdx)
  return g ? String.fromCharCode(65 + exIdx - g.start) : undefined
}

export function plateColour(rows: ActiveSessionExercise[], exIdx: number, warmup: boolean | undefined): PlateColour {
  if (warmup) return 'pale'
  const g = groupOf(rows, exIdx)
  return g && (exIdx - g.start) % 2 === 1 ? 'blue' : 'bright'
}

/** Which round of its superset a set belongs to, from 1; rounds of nothing but warm-ups do not count.
 *  Null outside a superset, and in such a round. */
export function roundOf(rows: ActiveSessionExercise[], exIdx: number, setIdx: number): { n: number; total: number } | null {
  const g = groupOf(rows, exIdx)
  if (!g) return null
  const members = rows.slice(g.start, g.end + 1)
  const rounds = Array.from({ length: totalRounds(members, 0, members.length - 1) }, (_, r) => r)
    .filter((r) => members.some((m) => m.sets[r] && !m.sets[r].is_warmup))
  const at = rounds.indexOf(setIdx)
  return at < 0 ? null : { n: at + 1, total: rounds.length }
}

export interface Step { exIdx: number; setIdx: number }

/** The plates on the bar: an exercise's sets, or a superset's taken in turns. */
export function barSteps(rows: ActiveSessionExercise[], exIdx: number): Step[] {
  const g = groupOf(rows, exIdx)
  const members = g ? Array.from({ length: g.end - g.start + 1 }, (_, k) => g.start + k) : [exIdx]
  const rounds = Math.max(...members.map((i) => rows[i].sets.length))
  const out: Step[] = []
  for (let setIdx = 0; setIdx < rounds; setIdx++) {
    for (const i of members) if (rows[i].sets[setIdx]) out.push({ exIdx: i, setIdx })
  }
  return out
}
