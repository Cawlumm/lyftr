// How close somebody is to the current step's test, and the next small thing to aim at. From the best
// sets against the test, never from how often they came.
import type { Translate, WorkoutExercise } from '@lyftr/shared'
import type { Block, GoalState } from '@lyftr/shared/src/pro/goals/next'
import { PLANS, TIMED, type Move, type Need } from '@lyftr/shared/src/pro/goals/plans'
import type { Trained } from '@lyftr/shared/src/pro/types'

type MoveOf = (e: WorkoutExercise) => Move | undefined
type Lifts = Partial<Record<Move, { value: number; seconds: number }[]>>

/** The sets of this step's goal workouts, per move: repetitions or seconds, and a lowering's seconds. */
function setsAt(state: GoalState, step: number, workouts: readonly Trained[], moveOf: MoveOf): Lifts[] {
  const starts = new Set((state.sessions ?? []).filter((s) => s.step === step).map((s) => Date.parse(s.started_at)))
  return workouts.filter((w) => starts.has(Date.parse(w.started_at))).map((w) => {
    const lifts: Lifts = {}
    for (const e of w.exercises ?? []) {
      let move = moveOf(e)
      if (!move) continue
      // Knees stand for the step's own move, as the rules count them.
      if (move === 'knee_pushup' && state.goal === 'pushups' && step >= 2 && step <= 4) move = PLANS.pushups[step - 1].work[0].move
      for (const s of e.sets ?? []) {
        const value = (TIMED.includes(move) ? s.duration : s.reps) ?? 0
        if (value > 0 && !s.is_warmup) (lifts[move] ??= []).push({ value, seconds: s.duration ?? 0 })
      }
    }
    return lifts
  })
}

/** 0 to 1: the best single session against the closest group of the test. */
export function testShare(state: GoalState, step: number, test: readonly Need[][], workouts: readonly Trained[], moveOf: MoveOf): number {
  let best = 0
  for (const lifts of setsAt(state, step, workouts, moveOf)) {
    for (const group of test) {
      const shares = group.map((n) => (lifts[n.move] ?? [])
        .map((s) => Math.min(1, s.value / n.value) * (n.seconds ? Math.min(1, s.seconds / n.seconds) : 1))
        .sort((a, b) => b - a)
        .slice(0, n.sets)
        .reduce((a, b) => a + b, 0) / n.sets)
      best = Math.max(best, shares.reduce((a, b) => a + b, 0) / shares.length)
    }
  }
  return best
}

/** "Next: 9 in each set": what today's session asks of the move the test is about. Where the sets
 *  differ it names one: the first that asks for more than last time. */
export function nextThing(t: Translate, blocks: readonly Block[], test: readonly Need[][], last: Partial<Record<Move, number[]>>): string {
  const block = blocks.find((b) => b.move === test[0]?.[0]?.move) ?? blocks[0]
  if (!block) return ''
  const say = t as (k: string, v?: Record<string, unknown>) => string
  const values = block.sets.map((s) => (s.reps ?? s.seconds)!)
  if (TIMED.includes(block.move)) return say('goals.climb.nextSecs', { n: Math.max(...values) })
  if (block.move === 'lowering') return say('goals.climb.nextSlow', { n: Math.max(...block.sets.map((s) => s.seconds ?? 0)) })
  if (new Set(values).size === 1) return say('goals.climb.nextReps', { n: values[0] })
  const before = last[block.move] ?? []
  const at = Math.max(0, values.findIndex((v, i) => before[i] !== undefined && v > before[i]))
  return values[at] === (before[at] ?? NaN) + 1 ? say('goals.climb.nextMore', { set: at + 1 }) : say('goals.climb.nextIn', { n: values[at], set: at + 1 })
}

/** What a goal session added up to, and how much more that is than the last one on the same step.
 *  Repetitions where it has any, else the seconds held. null: nothing answered for. */
export function sessionTotal(state: GoalState, startedAt: string): { value: number; timed: boolean; more?: number } | null {
  const all = state.sessions ?? []
  const at = all.findIndex((s) => s.started_at === startedAt)
  if (at < 0) return null
  const sum = (i: number, timed: boolean) => (all[i].confirmed ?? []).reduce((n, c) => n + (timed ? (c.reps ? 0 : c.seconds ?? 0) : c.reps ?? 0), 0)
  const timed = sum(at, false) === 0
  const value = sum(at, timed)
  if (!value) return null
  let before = at - 1
  while (before >= 0 && (all[before].practice || all[before].step !== all[at].step || !all[before].confirmed?.length)) before--
  const last = before < 0 ? 0 : sum(before, timed)
  return { value, timed, ...(last > 0 && value > last && { more: value - last }) }
}
