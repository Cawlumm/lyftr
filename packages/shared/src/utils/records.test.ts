import { isBest, type KnownBest } from './records'
import { blankSessionSet } from '../stores/workoutSession'
import type { ActiveSessionExercise, ActiveSessionSet } from '../types'

const done = (weight: number, reps: number, extra: Partial<ActiveSessionSet> = {}): ActiveSessionSet =>
  ({ ...blankSessionSet(1), actual_weight: weight, actual_reps: reps, completed: true, ...extra })
const rows = (sets: ActiveSessionSet[], type?: string): ActiveSessionExercise[] =>
  [{ exercise_id: 1, exercise: { id: 1, tracking_type: type } as never, notes: '', sets }]
const known = (weight: number, reps: number, bodyweight = false): KnownBest =>
  ({ bodyweight, best_set: { weight, reps, workout_id: 1, started_at: '' } })
const last = (sets: ActiveSessionSet[], k?: KnownBest | null, type?: string) => isBest(rows(sets, type), 0, sets.length - 1, k)

describe('isBest', () => {
  it('beats the history by estimated 1RM', () => {
    expect(last([done(190, 8)], known(185, 8))).toBe('best')
    expect(last([done(185, 8)], known(185, 8))).toBe('no')
    expect(last([done(200, 3)], known(185, 8))).toBe('no')
  })

  it('never says best without a history to beat', () => {
    expect(last([done(500, 5)])).toBe('unknown')
    expect(last([done(500, 5)], null)).toBe('unknown')
    expect(last([done(500, 5)], { bodyweight: false, best_set: null })).toBe('unknown')
  })

  it('counts the sets already ticked today, in every row of the exercise', () => {
    expect(last([done(190, 8), done(190, 8)], known(185, 8))).toBe('no')
    expect(last([done(200, 8), done(190, 8)])).toBe('no')
    const two = [...rows([done(200, 8)]), ...rows([done(190, 8)])]
    expect(isBest(two, 1, 0, known(100, 5))).toBe('no')
    expect(last([done(200, 8, { is_warmup: true }), done(190, 8)], known(185, 8))).toBe('best')
  })

  it('ranks a set past 12 reps below any with an estimate, and by weight among themselves', () => {
    expect(last([done(300, 15)], known(100, 5))).toBe('no')
    expect(last([done(100, 5)], known(300, 15))).toBe('best')
    expect(last([done(110, 15)], known(100, 20))).toBe('best')
  })

  it('takes reps first for bodyweight', () => {
    expect(last([done(0, 13)], known(0, 12, true), 'reps')).toBe('best')
    expect(last([done(0, 12)], known(0, 12, true), 'reps')).toBe('no')
  })

  it('reads an empty field as the target, ignores warm-ups and unweighted sets, and knows no best for a hold', () => {
    expect(last([done(0, 0, { target_weight: 190, target_reps: 8 })], known(185, 8))).toBe('best')
    expect(last([done(400, 8, { is_warmup: true })], known(185, 8))).toBe('no')
    expect(last([done(0, 8)], known(185, 8))).toBe('no')
    expect(last([done(0, 0, { duration: 60 })], known(185, 8), 'time')).toBe('unknown')
  })
})

// The same kilo weight, imported (four places) and typed in the app (unrounded), is one weight.
describe('isBest and imported kilos', () => {
  const halfKilos = [1.5, 5.5, 6.5, 7.5, 10.5, 30.5, 67.5, 91.5, 187.5, 337.5, 396.5, 457.5, 476.5, 562.5]
  it.each(halfKilos)('%s kg is not a new best over itself', (kg) => {
    const typed = kg * 2.20462
    const imported = Math.round(typed * 10000) / 10000
    for (const reps of [1, 3, 5, 8, 10, 15]) {
      expect(last([done(typed, reps)], known(imported, reps))).toBe('no')
      expect(last([done(imported, reps), done(typed, reps)], known(1, 1))).toBe('no')
    }
  })
})
