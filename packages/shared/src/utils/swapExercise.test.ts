import type { ActiveSessionExercise, Exercise } from '../types'
import { blankSessionSet } from '../stores/workoutSession'
import { swapInSession } from './swapExercise'
import { nextSupersetTarget } from './supersets'
import type { LastTimes } from './lastSets'

const ex = (id: number) => ({ id, name: `E${id}`, equipment: 'barbell', muscle_group: 'chest' }) as unknown as Exercise
const row = (id: number, done: number, total: number, group?: number): ActiveSessionExercise => ({
  exercise_id: id, exercise: ex(id), notes: 'n', rest_seconds: 120, superset_group: group ?? null,
  sets: Array.from({ length: total }, (_, i) => ({
    ...blankSessionSet(i + 1), target_reps: 8, actual_reps: 8, target_weight: 100, actual_weight: 100,
    program_set_id: id * 10 + i, completed: i < done,
  })),
})
const last: LastTimes = { 9: { exercise_id: 9, started_at: '2026-01-01T00:00:00Z', tz_offset_minutes: 0, sets: [{ reps: 10, weight: 60, duration: 0, distance: 0 }] } }
const shape = (rows: ActiveSessionExercise[]) =>
  rows.map((r) => `${r.exercise_id}${r.superset_group ? `/${r.superset_group}` : ''}:${r.sets.map((s) => (s.completed ? 'x' : 'o')).join('')}`).join(' ')

describe('swapInSession', () => {
  it('replaces a row with nothing done in its place; reps go along, the weight is last time’s', () => {
    const out = swapInSession([row(1, 0, 3), row(2, 0, 2)], 0, ex(9), last)!
    expect([shape(out.exercises), out.at]).toEqual(['9:ooo 2:oo', 0])
    expect(out.exercises[0].rest_seconds).toBe(120)
    expect(out.exercises[0].notes).toBe('')
    expect(out.exercises[0].sets.map((s) => [s.target_reps, s.target_weight, s.actual_weight, s.program_set_id])).toEqual(
      Array(3).fill([8, 0, 60, undefined]))
  })

  it('has no weight for an exercise never done', () => {
    const out = swapInSession([row(1, 0, 1)], 0, ex(7), last)!
    expect([out.exercises[0].sets[0].actual_weight, out.exercises[0].sets[0].target_weight]).toEqual([0, 0])
  })

  it('leaves done sets with their exercise and moves the rest after it', () => {
    const out = swapInSession([row(1, 2, 3), row(2, 0, 2)], 0, ex(9), last)!
    expect([shape(out.exercises), out.at]).toEqual(['1:xx 9:o 2:oo', 1])
    expect(out.exercises[1].sets[0].set_number).toBe(1)
  })

  it('keeps a superset’s place and partner before anything is done', () => {
    const out = swapInSession([row(1, 0, 2, 1), row(2, 0, 2, 1)], 1, ex(9), last)!
    expect(shape(out.exercises)).toBe('1/1:oo 9/1:oo')
  })

  it('splits off the rounds behind, and the partner still takes turns with the new one', () => {
    const out = swapInSession([row(1, 1, 3, 1), row(2, 1, 3, 1), row(3, 0, 1)], 1, ex(9), last)!
    expect([shape(out.exercises), out.at]).toEqual(['1/1:x 2/1:x 1/2:oo 9/2:oo 3:o', 3])
    expect(nextSupersetTarget(out.exercises, 3, -1)).toEqual({ exIdx: 2, setIdx: 0 })
    expect(nextSupersetTarget(out.exercises, 2, 0)).toEqual({ exIdx: 3, setIdx: 0 })
  })

  it('mid-round: the partner’s set already done stays in the running group, so it is the new one’s turn', () => {
    const out = swapInSession([row(1, 1, 2, 1), row(2, 0, 2, 1)], 1, ex(9), last)!
    expect(shape(out.exercises)).toBe('1/1:xo 9/1:oo')
    expect(nextSupersetTarget(out.exercises, 1, -1)).toEqual({ exIdx: 1, setIdx: 0 })
  })

  it('has nothing to swap once every set is done', () => {
    expect(swapInSession([row(1, 2, 2)], 0, ex(9), last)).toBeNull()
  })
})
