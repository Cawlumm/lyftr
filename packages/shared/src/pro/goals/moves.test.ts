// Which step somebody stands on, after two phones of one account each recorded moves.
import { lift, moveOf, on, Person } from './fixtures'
import { nextFor } from './next'
import { nextMove, numbered, standsAt } from './moves'
import type { GoalState } from './next'

const at = (day: number, hour = 12) => `${on(day)}T${String(hour).padStart(2, '0')}:00:00.000Z`
const goal = (start = 3): GoalState => ({ goal: 'pushups', began: on(0), start, moves: [], sessions: [] })
/** The state with one more move, recorded as the app records it. */
const moved = (state: GoalState, to: number, day: number, more: { test?: true; hour?: number } = {}): GoalState =>
  ({ ...state, moves: [...state.moves, nextMove(state, { at: at(day, more.hour), day: on(day), to, ...(more.test && { test: true }) })] })
const merged = (a: GoalState, b: GoalState): GoalState => ({ ...a, moves: [...a.moves, ...b.moves.filter((m) => !a.moves.some((x) => x.at === m.at && x.to === m.to))] })
const both = (a: GoalState, b: GoalState) => [standsAt(merged(a, b)).step, standsAt(merged(b, a)).step]

it('keeps the further step when the other phone moved up less, later', () => {
  const a = moved(moved(goal(), 4, 1), 5, 1, { hour: 13 })
  const b = moved(goal(), 4, 2)
  expect(both(a, b)).toEqual([5, 5])
  const next = nextFor({ state: merged(a, b), workouts: [], today: on(3), moveOf })
  expect(next).toMatchObject({ kind: 'session', step: 5 })
})

it('takes a step back that was made knowing where one stood', () => {
  const a = moved(moved(goal(), 4, 1), 5, 2)
  expect(standsAt(moved(a, 4, 3)).step).toBe(4)
})

it('leaves a step back from a phone that had not seen the further step', () => {
  const a = moved(moved(goal(), 4, 1), 5, 1, { hour: 13 })
  const b = moved(moved(goal(), 4, 1, { hour: 8 }), 3, 2)
  expect(both(a, b)).toEqual([5, 5])
})

it('lets a new start test set the step', () => {
  const a = moved(moved(goal(), 4, 1), 5, 2)
  expect(standsAt(moved(a, 2, 30, { test: true })).step).toBe(2)
})

it('is not held by a move from a phone whose clock is months ahead', () => {
  const wrong = moved(goal(), 4, 200)
  const later = moved(wrong, 3, 2)
  expect(standsAt(later).step).toBe(3)
})

it('counts passes after a move from a clock months ahead', () => {
  let state = moved(goal(1), 2, 200)
  const p = new Person('pushups', 1)
  p.state = state
  for (const day of [2, 5]) p.log(on(day), 2, [lift('counter_pushup', [12, 12, 12])])
  state = p.state
  const next = nextFor({ state, workouts: p.workouts, today: on(8), moveOf })
  if (next.kind !== 'session') throw new Error(next.kind)
  expect(next.passes).toBeGreaterThan(0)
})

it('numbers the moves of an earlier build in their own order, and they stand where they did', () => {
  const old: GoalState = { ...goal(), moves: [{ at: at(5), day: on(5), to: 4 }, { at: at(1), day: on(1), to: 5 }] }
  expect(numbered(old).map((m) => [m.n, m.from, m.to])).toEqual([[1, 3, 5], [2, 5, 4]])
  expect(standsAt(old).step).toBe(4)
})
