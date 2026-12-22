import { createWorkoutSession, blankSessionSet, WORKOUT_SESSION_KEY } from './workoutSession'
import { createMemoryStorage } from '../testing/memoryStorage'
import { displayToLbs, displayWeight } from '../utils/weight'
import { clampStep, setStep } from '../utils/number'
import type { ActiveSessionExercise, ActiveSessionSet } from '../types'

const set = (n: number, weight = 100, extra: Partial<ActiveSessionSet> = {}): ActiveSessionSet =>
  ({ ...blankSessionSet(n), target_weight: weight, actual_weight: weight, target_reps: 8, actual_reps: 8, ...extra })
const exercise = (id: number, sets: ActiveSessionSet[], type?: string): ActiveSessionExercise =>
  ({ exercise_id: id, exercise: { id, name: `ex${id}`, tracking_type: type } as never, notes: '', sets })
const four = () => [set(1), set(2), set(3), set(4)]

function start(...exercises: ActiveSessionExercise[]) {
  const storage = createMemoryStorage()
  const use = createWorkoutSession(storage)
  const store = () => use.getState()
  store().startSession('Push', exercises)
  const sets = (ex = 0) => store().session!.exercises[ex].sets
  const weights = (ex = 0) => sets(ex).map((s) => s.actual_weight)
  const done = (ex = 0) => sets(ex).map((s) => s.completed)
  const type = (setIdx: number, ...values: number[]) => values.forEach((v) => store().updateSet(0, setIdx, 'actual_weight', v))
  return { storage, store, sets, weights, done, type }
}

describe('a changed weight follows to the sets still to come', () => {
  it('moves the later sets that had the same weight, not the earlier ones', () => {
    const t = start(exercise(1, four()))
    t.type(1, 105)
    expect(t.weights()).toEqual([100, 105, 105, 105])
  })

  it('takes the sets chosen at the first keystroke, not the ones a half-typed number matches', () => {
    const t = start(exercise(1, [set(1), set(2), set(3), set(4, 18)]))
    t.type(0, 1, 18, 185)
    expect(t.weights()).toEqual([185, 185, 185, 18])
  })

  it('keeps them through a cleared field and a reps change in between', () => {
    const t = start(exercise(1, [set(1), set(2), set(3, 110)]))
    t.type(0, 105)
    t.store().updateSet(0, 0, 'actual_reps', 7)
    t.type(0, 110, 0, 115)
    expect(t.weights()).toEqual([115, 115, 110])
    expect(t.sets().map((s) => s.actual_reps)).toEqual([7, 8, 8])
  })

  it('chooses again after any other change to the sets', () => {
    const t = start(exercise(1, four()))
    t.type(0, 105)
    t.type(2, 120)
    t.type(0, 110)
    expect(t.weights()).toEqual([110, 110, 120, 120])
  })

  it('leaves done sets, warm-ups and sets set differently alone', () => {
    const t = start(exercise(1, [set(1), set(2, 100, { completed: true }), set(3, 100, { is_warmup: true }), set(4, 95), set(5)]))
    t.type(0, 105)
    expect(t.weights()).toEqual([105, 100, 100, 95, 105])
  })

  it('does not follow from a warm-up or from a set already done', () => {
    const t = start(exercise(1, [set(1, 100, { is_warmup: true }), set(2, 100, { completed: true }), set(3)]))
    t.type(0, 50)
    t.type(1, 90)
    expect(t.weights()).toEqual([50, 90, 100])
  })

  it('tells two empty sets apart by their targets', () => {
    const t = start(exercise(1, [
      set(1, 100, { actual_weight: 0 }), set(2, 100, { actual_weight: 0 }), set(3, 120, { actual_weight: 0 }),
    ]))
    t.type(0, 105)
    expect(t.weights()).toEqual([105, 105, 0])
  })

  it('fills every set from one entry when none had a weight', () => {
    const t = start(exercise(1, [set(1, 0), set(2, 0), set(3, 0)]))
    t.type(0, 1, 14, 140)
    expect(t.weights()).toEqual([140, 140, 140])
  })

  it('follows the load of weight-with-time sets and stays inside its exercise in a superset', () => {
    const held = [set(1, 45), set(2, 45)]
    const t = start({ ...exercise(1, held, 'time_weight'), superset_group: 1 }, { ...exercise(2, [set(1, 45), set(2, 45)]), superset_group: 1 })
    t.type(0, 55)
    expect(t.weights(0)).toEqual([55, 55])
    expect(t.weights(1)).toEqual([45, 45])
  })
})

describe('steps', () => {
  it('are by equipment and unit', () => {
    const w = (equipment: string, unit: string, smallPlates?: boolean) => setStep('weight', { equipment, unit, smallPlates })
    expect([w('barbell', 'lb'), w('e-z-curl-bar', 'lb'), w('barbell', 'lb', true), w('dumbbell', 'lb', true)]).toEqual([5, 5, 2.5, 5])
    expect([w('cable', 'lb'), w('machine', 'lb'), w('other', 'lb'), w('', 'lb')]).toEqual([2.5, 2.5, 2.5, 2.5])
    expect([w('barbell', 'kg'), w('dumbbell', 'kg'), w('cable', 'kg')]).toEqual([2.5, 2.5, 2.5])
    expect([setStep('reps'), setStep('duration'), setStep('duration', { cardio: true }), setStep('distance')]).toEqual([1, 5, 15, 0.1])
  })

  it('come back to the same stored weight after twenty up and twenty down', () => {
    for (const [unit, from] of [['kg', 60], ['lb', 135]] as const) {
      const step = setStep('weight', { equipment: 'barbell', unit })
      let lbs = displayToLbs(from, unit)
      for (const way of [1, -1]) {
        for (let i = 0; i < 20; i++) lbs = displayToLbs(clampStep(displayWeight(lbs, unit), way * step), unit)
      }
      expect(lbs).toBe(displayToLbs(from, unit))
    }
  })
})

describe('undoLast', () => {
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date('2026-12-22T10:00:00Z')) })
  afterEach(() => { jest.useRealTimers() })

  // As the app logs a set: tick it, then start its rest.
  const log = (t: ReturnType<typeof start>, ex: number, s: number) => {
    t.store().completeSet(ex, s)
    t.store().startRest(120, ex, s)
  }

  it('takes back the last ticked set, not the last in the list', () => {
    const t = start(exercise(1, four()), exercise(2, four()))
    t.store().completeSet(1, 2)
    t.store().completeSet(0, 1)
    expect(t.store().undoLast()).toEqual({ exIdx: 0, setIdx: 1 })
    expect(t.store().undoLast()).toEqual({ exIdx: 1, setIdx: 2 })
    expect(t.store().undoLast()).toBeNull()
    expect([...t.done(0), ...t.done(1)]).not.toContain(true)
    expect(t.sets(0)[1]).not.toHaveProperty('log_id')
  })

  it('forgets a tick that was un-ticked by hand', () => {
    const t = start(exercise(1, four()))
    t.store().completeSet(0, 0)
    t.store().completeSet(0, 1)
    t.store().completeSet(0, 1)
    expect(t.store().undoLast()).toEqual({ exIdx: 0, setIdx: 0 })
  })

  it('brings back the rest the tap ended, less the time passed', () => {
    const t = start(exercise(1, four()))
    log(t, 0, 0)
    const endsAt = t.store().restEndsAt
    jest.advanceTimersByTime(30_000)
    log(t, 0, 1)
    jest.advanceTimersByTime(5_000)
    t.store().undoLast()
    expect(t.store()).toMatchObject({ restEndsAt: endsAt, restExIdx: 0, restSetIdx: 0, restDurationSec: 120 })
  })

  it('brings back a paused rest, but not one that has run out meanwhile', () => {
    const paused = start(exercise(1, four()))
    log(paused, 0, 0)
    paused.store().pauseRest()
    log(paused, 0, 1)
    jest.advanceTimersByTime(600_000)
    paused.store().undoLast()
    expect(paused.store().restPausedRemainingMs).toBe(120_000)

    const late = start(exercise(1, four()))
    log(late, 0, 0)
    log(late, 0, 1)
    jest.advanceTimersByTime(121_000)
    late.store().undoLast()
    expect(late.store()).toMatchObject({ restEndsAt: null, restExIdx: null })
  })

  it('leaves a rest that another tick started', () => {
    const t = start(exercise(1, four()))
    log(t, 0, 0)
    t.store().completeSet(0, 1)
    t.store().undoLast()
    expect(t.store()).toMatchObject({ restExIdx: 0, restSetIdx: 0 })
  })

  it('finds its set and the rest after a reorder', () => {
    const t = start(exercise(1, four()), exercise(2, four()))
    log(t, 0, 0)
    log(t, 0, 1)
    t.store().moveExercise(0, 1)
    expect(t.store().undoLast()).toEqual({ exIdx: 1, setIdx: 1 })
    expect(t.store()).toMatchObject({ restExIdx: 1, restSetIdx: 0 })
    expect(t.done(1)).toEqual([true, false, false, false])
  })

  it('does nothing to the sets when the last ticked one has been removed, or its exercise', () => {
    for (const remove of ['set', 'exercise'] as const) {
      const t = start(exercise(1, four()), exercise(2, four()))
      t.store().completeSet(0, 0)
      t.store().completeSet(1, 0)
      if (remove === 'set') t.store().removeSet(1, 0)
      else t.store().removeExercise(1)
      expect(t.store().undoLast()).toBeNull()
      expect(t.done(0)[0]).toBe(true)
      expect(t.store().undoLast()).toEqual({ exIdx: 0, setIdx: 0 })
    }
  })

  it('works after a restart, without bringing a rest back', async () => {
    const t = start(exercise(1, four()))
    log(t, 0, 0)
    log(t, 0, 1)
    const next = createWorkoutSession(t.storage)
    await next.getState().hydrate()
    expect(next.getState().undoLast()).toEqual({ exIdx: 0, setIdx: 1 })
    expect(next.getState().restEndsAt).toBeNull()
  })

  it('opens a session saved before this and has nothing to take back', async () => {
    const storage = createMemoryStorage()
    await storage.set(WORKOUT_SESSION_KEY, JSON.stringify({ name: 'Old', started_at: '2026-12-22T09:00:00Z', exercises: [exercise(1, [set(1, 100, { completed: true }), set(2)])] }))
    const use = createWorkoutSession(storage)
    await use.getState().hydrate()
    expect(use.getState().undoLast()).toBeNull()
    use.getState().completeSet(0, 1)
    expect(use.getState().undoLast()).toEqual({ exIdx: 0, setIdx: 1 })
  })

  it('counts eight quick ticks as eight sets and takes them back in order, sending no log ids', () => {
    const t = start(exercise(1, Array.from({ length: 8 }, (_, i) => set(i + 1))))
    for (let i = 0; i < 8; i++) log(t, 0, i)
    expect(t.done()).toEqual(Array(8).fill(true))
    expect(JSON.stringify(t.store().buildPayload())).not.toContain('log')
    for (let i = 7; i >= 0; i--) expect(t.store().undoLast()).toEqual({ exIdx: 0, setIdx: i })
  })
})
