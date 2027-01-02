import type { ActiveSessionExercise } from '@lyftr/shared'
import { actionFor, roundOf } from './model'

const row = (group: number | null, ...warmups: boolean[]) => ({ superset_group: group, sets: warmups.map((is_warmup) => ({ is_warmup })) }) as unknown as ActiveSessionExercise

describe('roundOf', () => {
  it('counts a round once for all of its lifts, up to the longest one', () => {
    const rows = [row(1, false, false, false), row(1, false, false), row(null, false)]
    expect([roundOf(rows, 0, 0), roundOf(rows, 1, 0), roundOf(rows, 0, 2)]).toEqual([{ n: 1, total: 3 }, { n: 1, total: 3 }, { n: 3, total: 3 }])
    expect(roundOf(rows, 2, 0)).toBeNull()
  })

  it('leaves a round of only warm-ups out, and keeps one where one lift warms up', () => {
    const both = [row(1, true, false), row(1, true, false)]
    expect([roundOf(both, 0, 0), roundOf(both, 1, 1)]).toEqual([null, { n: 1, total: 1 }])
    expect(roundOf([row(1, true, false), row(1, false, false)], 1, 0)).toEqual({ n: 1, total: 2 })
  })
})

// The catalogue files loaded lifts and dips alike under "other": only the body-weight ones skip the question.
describe('actionFor', () => {
  const at = (equipment: string, name: string) => actionFor(
    [{ exercise: { name, equipment, tracking_type: 'weight_reps' }, sets: [{ set_number: 1, target_reps: 8, actual_reps: 8, target_weight: 0, actual_weight: 0 }] }] as unknown as ActiveSessionExercise[],
    0, { setIdx: 0, editing: false } as never,
  )
  it.each([
    ['barbell', 'Bench Press', 'weight'], ['machine', 'Leg Press', 'weight'], ['body-only', 'Pushups', 'log'],
    ['other', 'Trap Bar Deadlift', 'weight'], ['other', 'Weighted Pull Ups', 'weight'], ['other', 'Ring Dips', 'log'],
  ])('%s, %s, without a weight: %s', (equipment, name, action) => {
    expect(at(equipment, name)).toBe(action)
  })
})
