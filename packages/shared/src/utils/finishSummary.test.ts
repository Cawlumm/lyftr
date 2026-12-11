import { finishSummary } from './finishSummary'
import type { ActiveSessionExercise } from '../types'

const set = (o: Partial<ActiveSessionExercise['sets'][number]>) =>
  ({ set_number: 1, target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false, ...o })
const ex = (sets: ReturnType<typeof set>[]) => ({ exercise_id: 1, exercise: {} as never, notes: '', sets }) as ActiveSessionExercise

describe('finishSummary (en-US, lb unless stated)', () => {
  it('is null when no working set is done', () => {
    expect(finishSummary([ex([set({}), set({ completed: true, is_warmup: true, actual_reps: 5, actual_weight: 45 })])], 'lbs', 600)).toBeNull()
  })

  it('sums reps x weight over completed sets that count, rounds minutes', () => {
    const s = finishSummary([ex([
      set({ completed: true, actual_reps: 10, actual_weight: 100 }),
      set({ completed: true, actual_reps: 5, actual_weight: 200 }),
      set({ completed: true, is_warmup: true, actual_reps: 10, actual_weight: 45 }),
      set({ completed: false, actual_reps: 10, actual_weight: 300 }),
    ])], 'lbs', 2520 + 20)
    expect(s).toEqual({ minutes: 42, sets: 2, volume: 2000 })
  })

  it('has zero volume for timed or bodyweight-only sets', () => {
    const s = finishSummary([ex([set({ completed: true, actual_reps: 0, actual_weight: 50 })])], 'lbs', 60)
    expect(s).toEqual({ minutes: 1, sets: 1, volume: 0 })
  })

  it('converts volume to kg', () => {
    const s = finishSummary([ex([set({ completed: true, actual_reps: 10, actual_weight: 220.462 })])], 'kg', 0)
    expect(s?.volume).toBe(1000)
  })
})
