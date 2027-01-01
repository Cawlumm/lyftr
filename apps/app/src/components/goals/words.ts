// The plan's numbers said in words.
import { formatNumber, type Translate } from '@lyftr/shared'
import { PLANS, TIMED, type Goal, type Move, type Need, type Step } from '@lyftr/shared/src/pro/goals/plans'

const at = (t: Translate, key: string, values?: Record<string, unknown>) => (t as (k: string, v?: Record<string, unknown>) => string)(key, values)

// Typical heights of what is leaned on, said in the person's own units.
const HEIGHTS: Partial<Record<Move, { cm: number; in: number }>> = {
  counter_pushup: { cm: 90, in: 36 }, sofa_pushup: { cm: 60, in: 24 }, bench_pushup: { cm: 45, in: 18 }, low_step_pushup: { cm: 30, in: 12 },
}

/** How a move is done, with its height where it has one. */
export function howText(t: Translate, move: Move, weightUnit: string | undefined): string {
  const height = HEIGHTS[move]
  const unit = weightUnit === 'kg' ? 'cm' : 'in'
  return at(t, `goals.how.${move}`, height && { h: `${formatNumber(height[unit])} ${at(t, `goals.unit.${unit}`)}` })
}

export const stepName = (t: Translate, goal: Goal, step: number) => at(t, `goals.step.${goal}.${step}`)
export const winTitle = (t: Translate, goal: Goal, step: number) => at(t, `goals.win.${goal}.${step}`)

export function workLines(t: Translate, step: Step): string[] {
  return step.work.map((w) => {
    const move = t(`goals.move.${w.move}`)
    const timed = TIMED.includes(w.move)
    return at(t, timed ? 'goals.work.secs' : w.min === w.max ? 'goals.work.setsFixed' : 'goals.work.sets', { move, sets: w.sets, min: w.min, max: w.max })
  })
}

function needText(t: Translate, n: Need): string {
  const move = t(`goals.move.${n.move}`)
  const timed = TIMED.includes(n.move)
  const text = n.sets === 1
    ? at(t, timed ? 'goals.work.oneSecs' : 'goals.work.one', { move, min: n.value })
    : timed ? `${move}: ${n.sets} × ${n.value} s` : at(t, 'goals.work.setsFixed', { move, sets: n.sets, min: n.value })
  return n.seconds ? at(t, 'goals.work.at', { text, s: n.seconds }) : text
}

/** Any one of the groups passes the step; all of a group at once. */
export const testText = (t: Translate, test: readonly Need[][]): string => test
  .map((group) => group.map((n) => needText(t, n)).reduce((a, b) => at(t, 'goals.work.and', { a, b })))
  .reduce((a, b) => at(t, 'goals.work.or', { a, b }))

export const stepsOf = (goal: Goal) => PLANS[goal].length

/** A session's length as planned: about forty seconds a set, and its rests. */
export const minutesOf = (blocks: readonly { sets: readonly unknown[]; rest: number }[]) =>
  Math.round(blocks.reduce((n, b) => n + b.sets.length * (40 + b.rest), 0) / 60)

/** The person's own reason, said back. Nothing for "something else" or a skip. */
const LINES = ['strong', 'keepUp', 'look', 'fun']
export const whyLine = (t: Translate, why: string | null): string | undefined => (why && LINES.includes(why) ? at(t, `goals.why.line.${why}`) : undefined)
