import { groupOf, needsWeight, nextIncompleteSet, trackingTypeOf, setInputs, type ActiveSessionExercise } from '@lyftr/shared'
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
  const at = sets[cursor] && !sets[cursor].completed ? cursor : nextIncompleteSet(sets, -1)
  return { setIdx: at, editing: false }
}

/** The exercise to move on to: the next one with a set still to do, round to the start; -1 when none. */
export function nextOpenExercise(rows: ActiveSessionExercise[], from: number): number {
  for (let k = 1; k < rows.length; k++) {
    const i = (from + k) % rows.length
    if (rows[i].sets.some((s) => !s.completed)) return i
  }
  return -1
}

export type Action = 'back' | 'next' | 'finish' | 'weight' | 'hold' | 'stop' | 'log'

export function actionFor(rows: ActiveSessionExercise[], exIdx: number, shown: Shown): Action {
  if (shown.editing) return 'back'
  const row = rows[exIdx]
  const set = row.sets[shown.setIdx]
  if (!set) return nextOpenExercise(rows, exIdx) >= 0 ? 'next' : 'finish'
  const inputs = setInputs(trackingTypeOf(row.exercise))
  if (set.timer_started_at != null) return 'stop'
  if (needsWeight(row.exercise) && !(set.actual_weight > 0) && !(set.target_weight > 0)) return 'weight'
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
  if (warmup) return 'cream'
  const g = groupOf(rows, exIdx)
  return g && (exIdx - g.start) % 2 === 1 ? 'blue' : 'bright'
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
