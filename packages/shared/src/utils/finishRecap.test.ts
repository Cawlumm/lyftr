import type { ActiveSessionExercise } from '../types'
import { finishRecap } from './finishRecap'

const ex = (type: string, sets: object[]) => ({ exercise_id: 1, exercise: { id: 1, name: 'X', tracking_type: type }, notes: '', sets }) as unknown as ActiveSessionExercise
const reps = (completed: boolean, extra = {}) => ({ target_reps: 10, actual_reps: 10, target_weight: 0, actual_weight: 0, completed, ...extra })
const recap = (exercises: ActiveSessionExercise[], seconds = 2280) => finishRecap({ exercises }, seconds)

describe('finishRecap', () => {
  it('counts what was done', () => {
    expect(recap([ex('weight_reps', [reps(true), reps(true)]), ex('reps', [reps(true)])])).toEqual({ exercises: 2, sets: 3, planned: 3, minutes: 38, share: 'all', missed: false })
  })

  it('leaves out an exercise with nothing done and says how much was', () => {
    expect(recap([ex('weight_reps', [reps(true), reps(true)]), ex('reps', [reps(false)])])).toMatchObject({ exercises: 1, sets: 2, planned: 3, share: 'most' })
    expect(recap([ex('weight_reps', [reps(true), reps(false), reps(false)])])).toMatchObject({ sets: 1, planned: 3, share: 'some' })
  })

  it('counts a ticked hold with only its target, because that is saved, and not one with nothing', () => {
    const hold = (extra: object) => ({ target_reps: 0, actual_reps: 0, completed: true, ...extra })
    expect(recap([ex('time', [hold({ target_duration: 20 }), hold({})])])).toMatchObject({ exercises: 1, sets: 1, planned: 2 })
  })

  it('a very short one is under a minute, never negative', () => {
    expect(recap([ex('reps', [reps(true)])], 20).minutes).toBe(0)
    expect(recap([ex('reps', [reps(true)])], -50).minutes).toBe(0)
  })

  it('knows a missed set: one left out, or done short of what was asked', () => {
    expect(recap([ex('reps', [reps(true), reps(false)])]).missed).toBe(true)
    expect(recap([ex('weight_reps', [reps(true, { actual_reps: 8 })])]).missed).toBe(true)
    expect(recap([ex('weight_reps', [reps(true, { target_weight: 100, actual_weight: 95 })])]).missed).toBe(true)
    expect(recap([ex('weight_reps', [reps(true, { target_weight: 100, actual_weight: 105 }), reps(true, { is_warmup: true, actual_reps: 2 })])]).missed).toBe(false)
  })

  it('warm-ups count only when nothing else was done', () => {
    expect(recap([ex('reps', [reps(true, { is_warmup: true }), reps(true)])])).toMatchObject({ sets: 1, planned: 1 })
    expect(recap([ex('reps', [reps(true, { is_warmup: true }), reps(false)])])).toMatchObject({ exercises: 1, sets: 1, share: 'some' })
  })
})
