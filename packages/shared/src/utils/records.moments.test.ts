import { againstLast, newBestSets, type KnownBest } from './records'
import type { ActiveSessionExercise, ActiveSessionSet, Set as LoggedSet } from '../types'

const set = (weight: number, reps: number, extra: Partial<ActiveSessionSet> = {}): ActiveSessionSet => ({
  set_number: 1, target_reps: reps, target_weight: weight, actual_reps: reps, actual_weight: weight, completed: true, ...extra,
})
const row = (sets: ActiveSessionSet[], id = 1) => ({ exercise_id: id, exercise: { id, name: 'Bench', equipment: 'barbell' }, sets, notes: '' }) as unknown as ActiveSessionExercise
const known = (weight: number, reps: number): KnownBest => ({ bodyweight: false, best_set: { weight, reps } as never })
const keys = (rows: ActiveSessionExercise[], k: KnownBest | undefined, logged: string[] = []) => [...newBestSets({ exercises: rows, logged }, () => k)]

describe('newBestSets', () => {
  it('marks only the first set ticked that beats what was held, also when a later one is heavier', () => {
    const rows = [row([set(105, 5, { log_id: 'a' }), set(110, 5, { log_id: 'b' })])]
    expect(keys(rows, known(100, 5), ['a', 'b'])).toEqual(['0:0'])
    expect(keys(rows, known(100, 5), ['b', 'a'])).toEqual(['0:1'])
  })

  it('has one for an exercise that stands twice', () => {
    expect(keys([row([set(105, 5, { log_id: 'a' })]), row([set(120, 5, { log_id: 'b' })])], known(100, 5), ['a', 'b'])).toEqual(['0:0'])
  })

  it('marks no warm-up, no unticked set, no tie, and nothing with no history', () => {
    expect(keys([row([set(200, 5, { is_warmup: true })])], known(100, 5))).toEqual([])
    expect(keys([row([set(200, 5, { completed: false })])], known(100, 5))).toEqual([])
    expect(keys([row([set(100, 5)])], known(100, 5))).toEqual([])
    expect(keys([row([set(200, 5)])], undefined)).toEqual([])
  })
})

describe('againstLast', () => {
  const was = (weight: number, reps: number, is_warmup?: boolean) => ({ weight, reps, is_warmup }) as unknown as LoggedSet

  it('holds the best working set of today against the best of last time', () => {
    expect(againstLast(row([set(100, 8), set(110, 8), set(200, 1, { is_warmup: true })]), [was(100, 8), was(95, 8), was(300, 5, true)]))
      .toEqual({ top: { weight: 110, reps: 8 }, was: { weight: 100, reps: 8 } })
  })

  it('says only today when there is no last time, and nothing with nothing done', () => {
    expect(againstLast(row([set(100, 8)]))).toEqual({ top: { weight: 100, reps: 8 } })
    expect(againstLast(row([set(100, 8, { completed: false })]))).toBeNull()
  })
})
