// Which step somebody stands on, from the moves two phones of one account may each have recorded.
// A clock says little then, so a move carries what its phone knew: `n`, one past the highest it had
// seen, `from`, the step stood on, and `after`, the start of the last session known.
// A move up takes the furthest. A step back counts only if it was made from where one stands or
// further. A new start test sets the step.
import type { GoalState } from './next'

export type StepMove = GoalState['moves'][number]
export type Numbered = StepMove & { n: number; from: number }

const ms = (at: string) => Date.parse(at)

const reach = (step: number, m: Numbered): number => {
  if (m.test) return m.to
  if (m.to > m.from) return Math.max(step, m.to)
  return m.to < m.from && m.from >= step ? m.to : step
}

/** The moves in the order they count in. One from an earlier build has no `n` or `from`: it takes
 *  them from where it stands among the others by its time. */
export function numbered(state: Pick<GoalState, 'start' | 'moves'>): Numbered[] {
  let step = state.start
  let n = 0
  return [...state.moves]
    .sort((a, b) => ms(a.at) - ms(b.at))
    .map((m) => {
      const move: Numbered = { ...m, n: m.n ?? n + 1, from: m.from ?? step }
      n = Math.max(n, move.n)
      step = reach(step, move)
      return move
    })
    .sort((a, b) => a.n - b.n || Number(!a.test) - Number(!b.test) || ms(a.at) - ms(b.at))
}

/** The step stood on, the move that put them there (if one did) and every move in order. */
export function standsAt(state: Pick<GoalState, 'start' | 'moves'>): { step: number; last?: Numbered; moves: Numbered[] } {
  const moves = numbered(state)
  let step = state.start
  let last: Numbered | undefined
  for (const move of moves) {
    const next = reach(step, move)
    // The same step chosen again counts too; a second phone's copy of a move already made does not.
    if (next !== step || move.test || (move.to === step && move.from === step)) last = move
    step = next
  }
  return { step, last, moves }
}

/** A move as it is recorded. `before`: the session it comes with, which counts on the new step. */
export function nextMove(state: GoalState, move: Pick<StepMove, 'at' | 'day' | 'to' | 'test'>, before?: string): Numbered {
  const { step, moves } = standsAt(state)
  const after = (state.sessions ?? [])
    .map((s) => s.started_at)
    .filter((started) => !before || ms(started) < ms(before))
    .sort((a, b) => ms(b) - ms(a))[0] ?? ''
  return { ...move, n: Math.max(0, ...moves.map((m) => m.n)) + 1, from: step, after }
}
