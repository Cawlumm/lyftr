import { createMemoryStorage } from '../testing/memoryStorage'
import type { ActiveSession, ActiveSessionExercise, ActiveSessionSet } from '../types'
import { cursorSet, isOpenSet, nextOpenExercise, nextOpenSet } from '../utils/workoutSets'
import { nextSupersetTarget } from '../utils/supersets'
import { swapInSession } from '../utils/swapExercise'
import { createWorkoutSession, WORKOUT_SESSION_KEY } from './workoutSession'

const set = (over: Partial<ActiveSessionSet> = {}): ActiveSessionSet =>
  ({ set_number: 1, target_reps: 8, target_weight: 185, actual_reps: 8, actual_weight: 185, completed: false, ...over })
const row = (id: number, sets: ActiveSessionSet[], over: Partial<ActiveSessionExercise> = {}): ActiveSessionExercise =>
  ({ exercise_id: id, exercise: { id, name: `E${id}` } as never, notes: '', sets, ...over })

const open = (...exercises: ActiveSessionExercise[]) => {
  const storage = createMemoryStorage()
  const store = createWorkoutSession(storage)
  const session: ActiveSession = { name: 'W', started_at: '2026-03-01T10:00:00Z', exercises }
  store.setState({ session })
  return { store, storage, sets: (i = 0) => store.getState().session!.exercises[i].sets }
}

it('puts a removed done set back with Undo, and un-ticks no other', () => {
  const { store, sets } = open(row(1, [set(), set({ actual_reps: 6 }), set()]))
  store.getState().completeSet(0, 0)
  store.getState().completeSet(0, 1)
  store.getState().removeSet(0, 0)
  expect(sets().map((s) => s.completed)).toEqual([true, false])
  expect(store.getState().undoLast()).toEqual({ exIdx: 0, setIdx: 0, restored: true })
  expect(sets().map((s) => [s.set_number, s.completed, s.actual_reps])).toEqual([[1, true, 8], [2, true, 6], [3, false, 8]])
  // Then the ticks, newest first.
  expect(store.getState().undoLast()).toEqual({ exIdx: 0, setIdx: 1 })
  expect(sets().map((s) => s.completed)).toEqual([true, false, false])
})

it('brings a removed set that was not done back with its numbers, stopwatch stopped', () => {
  jest.useFakeTimers()
  const { store, sets } = open(row(1, [set(), set({ actual_reps: 5, duration: 10 })]))
  store.getState().startSetTimer(0, 1)
  jest.advanceTimersByTime(3000)
  store.getState().removeSet(0, 1)
  expect(sets()).toHaveLength(1)
  jest.advanceTimersByTime(60_000)
  expect(store.getState().undoLast()).toEqual({ exIdx: 0, setIdx: 1, restored: true })
  expect(sets()[1]).toMatchObject({ actual_reps: 5, duration: 13, completed: false })
  expect(sets()[1].timer_started_at).toBeUndefined()
  jest.useRealTimers()
})

it('writes a held grip at most once a second, and when it is let go', () => {
  jest.useFakeTimers()
  const { store, storage } = open(row(1, [set()]))
  const write = jest.spyOn(storage, 'set')
  store.getState().holdSaves(true)
  for (let i = 1; i <= 10; i++) {
    jest.advanceTimersByTime(110)
    store.getState().updateSet(0, 0, 'actual_reps', 8 + i)
  }
  expect(write.mock.calls.filter(([k]) => k === WORKOUT_SESSION_KEY)).toHaveLength(1)
  store.getState().updateSet(0, 0, 'actual_reps', 30)
  store.getState().holdSaves(false)
  const saved = write.mock.calls.filter(([k]) => k === WORKOUT_SESSION_KEY)
  expect(saved).toHaveLength(2)
  expect(JSON.parse(saved[1][1]).exercises[0].sets[0].actual_reps).toBe(30)
  jest.useRealTimers()
})

it('does not ask again for a skipped warm-up, but does for one before the first working set', () => {
  const warm = set({ is_warmup: true })
  expect(nextOpenSet([warm, set()])).toBe(0)
  expect(nextOpenSet([warm, set({ completed: true }), set()])).toBe(2)
  expect(nextOpenSet([warm, set({ completed: true })])).toBe(-1)
  expect(isOpenSet([warm, set({ completed: true })], 0)).toBe(false)
  expect(nextOpenExercise([row(1, [set({ completed: true })]), row(2, [warm, set({ completed: true })]), row(3, [set()])])).toBe(2)
  const pair = [row(1, [warm, set({ completed: true }), set({ completed: true })], { superset_group: 1 }), row(2, [set({ completed: true }), set()], { superset_group: 1 })]
  expect(nextSupersetTarget(pair, 1, 1)).toBeNull()
})

it('leaves a superset partner’s note where it is when the partner has no sets left to carry it', () => {
  const rows = [
    row(1, [set({ completed: true }), set()], { superset_group: 1 }),
    row(2, [set({ completed: true })], { superset_group: 1, notes: 'elbows in' }),
  ]
  const swapped = swapInSession(rows, 0, { id: 9, name: 'New' } as never, {})!
  expect(swapped.exercises.find((e) => e.exercise_id === 2)!.notes).toBe('elbows in')
})

it('lands on the last set done, not on a skipped warm-up, when an exercise is finished', () => {
  expect(cursorSet([set({ is_warmup: true }), set({ completed: true })])).toBe(1)
  expect(cursorSet([set({ completed: true }), set()])).toBe(1)
})
