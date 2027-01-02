// The line at the end of a session: what it added up to, and more than last time only when it was.
import type { GoalState } from '@lyftr/shared/src/pro/goals/next'
import { sessionTotal } from './progress'

const three = (reps: number) => [0, 1, 2].map(() => ({ move: 'sofa_pushup' as const, reps }))
const state = (...sessions: NonNullable<GoalState['sessions']>): GoalState => ({ goal: 'pushups', began: '2026-01-01', start: 3, moves: [], sessions })

it('adds the repetitions and says how many more than the last on the same step', () => {
  const s = state({ started_at: 'a', step: 3, confirmed: three(5) }, { started_at: 'p', step: 3, practice: true, confirmed: three(9) },
    { started_at: 'other', step: 2, confirmed: three(1) }, { started_at: 'b', step: 3, confirmed: three(6) })
  expect(sessionTotal(s, 'b')).toEqual({ value: 18, timed: false, more: 3 })
})

it('says only the total when it is not more, and counts seconds where there are no repetitions', () => {
  expect(sessionTotal(state({ started_at: 'a', step: 3, confirmed: three(7) }, { started_at: 'b', step: 3, confirmed: three(6) }), 'b')).toEqual({ value: 18, timed: false })
  expect(sessionTotal(state({ started_at: 'h', step: 1, confirmed: [{ move: 'hang', seconds: 20 }, { move: 'hang', seconds: 15 }] }), 'h')).toEqual({ value: 35, timed: true })
  expect(sessionTotal(state({ started_at: 'x', step: 1 }), 'x')).toBeNull()
})
