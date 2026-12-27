import { createWorkoutSession, blankSessionSet, GYM_UI_KEY, WORKOUT_SESSION_KEY } from './workoutSession'
import type { StorageAdapter } from '../storage'
import type { ActiveSessionExercise } from '../types'

const memory = (init: Record<string, string> = {}): StorageAdapter => {
  const m = new Map(Object.entries(init))
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v) }, remove: async (k) => { m.delete(k) } }
}
const row = (id: number, done: number, total = 2): ActiveSessionExercise => ({
  exercise_id: id, exercise: { id, name: `E${id}` } as never, notes: '',
  sets: Array.from({ length: total }, (_, i) => ({ ...blankSessionSet(i + 1), target_reps: 5, actual_reps: 5, completed: i < done })),
})
const at = (s: ReturnType<typeof createWorkoutSession>) => [s.getState().gymPhase, s.getState().gymExIdx, s.getState().gymSetIdx]
const saved = (rows: ActiveSessionExercise[]) => JSON.stringify({ name: 'W', started_at: new Date().toISOString(), exercises: rows })

describe('where the gym screen opens', () => {
  it('a new workout: the plate of the first set still to do', () => {
    const store = createWorkoutSession(memory())
    store.getState().setGymState('exercise-info', 4, 2)
    store.getState().startSession('W', [row(1, 2), row(2, 0)])
    expect(at(store)).toEqual(['exercise', 1, 0])
  })

  it.each([['overview'], [null]])('a session saved in a phase that is gone (%s) opens on the plate', async (phase) => {
    const store = createWorkoutSession(memory({
      [WORKOUT_SESSION_KEY]: saved([row(1, 2), row(2, 1)]),
      ...(phase ? { [GYM_UI_KEY]: JSON.stringify({ phase, exIdx: 0, setIdx: 1 }) } : {}),
    }))
    await store.getState().hydrate()
    expect(at(store)).toEqual(['exercise', 1, 0])
  })

  it('keeps the set a saved plate was on', async () => {
    const store = createWorkoutSession(memory({
      [WORKOUT_SESSION_KEY]: saved([row(1, 0), row(2, 0)]),
      [GYM_UI_KEY]: JSON.stringify({ phase: 'exercise', exIdx: 1, setIdx: 1 }),
    }))
    await store.getState().hydrate()
    expect(at(store)).toEqual(['exercise', 1, 1])
  })

  it('closes How to when the app starts again', async () => {
    const store = createWorkoutSession(memory({
      [WORKOUT_SESSION_KEY]: saved([row(1, 0), row(2, 0)]),
      [GYM_UI_KEY]: JSON.stringify({ phase: 'exercise-info', exIdx: 1, setIdx: 1 }),
    }))
    await store.getState().hydrate()
    expect(at(store)).toEqual(['exercise', 1, 1])
  })

  it('a discard taken back opens where there is still something to do', () => {
    const store = createWorkoutSession(memory())
    store.getState().startSession('W', [row(1, 2), row(2, 0)])
    const snapshot = store.getState().session!
    store.getState().cancelSession()
    store.getState().restoreSession(snapshot)
    expect(at(store)).toEqual(['exercise', 1, 0])
  })
})

describe('swapExercise', () => {
  it('moves the cursor to the new row and the running rest with its set', () => {
    const store = createWorkoutSession(memory())
    store.getState().startSession('W', [row(1, 0, 3), row(2, 0)])
    store.getState().completeSet(0, 0)
    store.getState().startRest(60, 0, 0)
    expect(store.getState().swapExercise(0, { id: 9, name: 'E9' } as never)).toBe(1)
    expect(at(store)).toEqual(['exercise', 1, 0])
    expect([store.getState().restExIdx, store.getState().restSetIdx]).toEqual([0, 0])
    expect(store.getState().session!.exercises.map((e) => e.exercise_id)).toEqual([1, 9, 2])
  })
})
