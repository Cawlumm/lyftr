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

  it('does not follow from a warm-up', () => {
    const t = start(exercise(1, [set(1, 100, { is_warmup: true }), set(2), set(3)]))
    t.type(0, 50)
    expect(t.weights()).toEqual([50, 100, 100])
  })

  // 400 typed for 40, the set done, then put right: the next set must not offer 400.
  it('moves the sets still to come when the last set done is corrected', () => {
    const t = start(exercise(1, four()))
    t.type(0, 400)
    t.store().completeSet(0, 0)
    t.type(0, 4, 40)
    expect(t.weights()).toEqual([40, 40, 40, 40])
  })

  it('leaves the rest alone once a later set is done', () => {
    const t = start(exercise(1, four()))
    t.store().completeSet(0, 0)
    t.store().completeSet(0, 1)
    t.type(0, 90)
    expect(t.weights()).toEqual([90, 100, 100, 100])
  })

  it('leaves a set that was typed into alone when a done set is corrected', () => {
    const t = start(exercise(1, four()))
    t.type(2, 120)
    t.store().completeSet(0, 0)
    t.type(0, 90)
    expect(t.weights()).toEqual([90, 90, 120, 120])
  })

  it('does the same for weight-with-time sets', () => {
    const t = start(exercise(1, [set(1, 45), set(2, 45)], 'time_weight'))
    t.store().completeSet(0, 0)
    t.type(0, 55)
    expect(t.weights()).toEqual([55, 55])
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

describe('a changed weight goes only to sets of about as many reps', () => {
  const asks = (n: number, reps: number, weight = 0, extra: Partial<ActiveSessionSet> = {}) => set(n, weight, { target_reps: reps, actual_reps: reps, ...extra })
  const of = (...reps: number[]) => exercise(1, reps.map((r, i) => asks(i + 1, r)))

  it('stays off sets that ask for more than two more', () => {
    const t = start(of(5, 10, 15))
    t.type(0, 1, 10, 100)
    expect(t.weights()).toEqual([100, 0, 0])
    const near = start(of(5, 7, 8))
    near.type(0, 100)
    expect(near.weights()).toEqual([100, 100, 0])
  })

  it('passes a set of many over and still reaches a later one of few', () => {
    const t = start(of(5, 15, 5, 3))
    t.type(0, 100)
    expect(t.weights()).toEqual([100, 0, 100, 100])
    t.type(1, 60)
    expect(t.weights()).toEqual([100, 60, 100, 100])
  })

  it('is one typing for three sets of ten, and down a ladder of reps', () => {
    const t = start(of(10, 10, 10))
    t.type(0, 6, 60)
    expect(t.weights()).toEqual([60, 60, 60])
    const down = start(of(12, 10, 8))
    down.type(0, 60)
    expect(down.weights()).toEqual([60, 60, 60])
  })

  it('goes by the reps the set says now, also when they change half way', () => {
    const t = start(of(10, 10))
    t.store().updateSet(0, 0, 'actual_reps', 5)
    t.type(0, 100)
    expect(t.weights()).toEqual([100, 0])
    const later = start(of(10, 10))
    later.type(0, 60)
    later.store().updateSet(0, 0, 'actual_reps', 5)
    later.type(0, 1, 10, 100)
    expect(later.weights()).toEqual([100, 0])
  })

  it('a later set without reps gets it; from a set without reps none that asks for some', () => {
    const t = start(of(5, 0))
    t.type(0, 100)
    expect(t.weights()).toEqual([100, 100])
    const open = start(of(0, 10, 0))
    open.type(0, 100)
    expect(open.weights()).toEqual([100, 0, 100])
  })

  it('a done set put right: more goes to no set of many, less goes to every one that had the old weight', () => {
    const plan = () => exercise(1, [asks(1, 5, 100), asks(2, 10, 100), asks(3, 5, 100)])
    const up = start(plan())
    up.store().completeSet(0, 0)
    up.type(0, 1, 12, 120)
    expect(up.weights()).toEqual([120, 100, 120])
    const down = start(plan())
    down.store().completeSet(0, 0)
    down.type(0, 4, 40)
    expect(down.weights()).toEqual([40, 40, 40])
  })

  // The reps say what the next weight is for, so what was put right by then does not come back (all orders: carryWeight.test.ts).
  it('brings no older weight back when the reps change between two weights', () => {
    const t = start(of(10, 10, 10))
    t.type(0, 6, 60)
    t.store().completeSet(0, 0)
    t.type(0, 7, 70)
    t.type(0, 5, 50)
    expect(t.weights()).toEqual([50, 50, 50])
    // They had no weight of their own, and a triple says nothing about ten.
    t.store().updateSet(0, 0, 'actual_reps', 3)
    t.type(0, 1, 13, 130)
    expect(t.weights()).toEqual([130, 0, 0])

    const heavy = start(exercise(1, [asks(1, 10, 100), asks(2, 10, 100), asks(3, 10, 100)]))
    heavy.store().completeSet(0, 0)
    heavy.type(0, 6, 60)
    heavy.store().updateSet(0, 0, 'actual_reps', 3)
    heavy.type(0, 1, 13, 130)
    expect(heavy.weights()).toEqual([130, 60, 60])
    // And back to ten: the same sets follow again.
    heavy.store().updateSet(0, 0, 'actual_reps', 10)
    heavy.type(0, 6, 65)
    expect(heavy.weights()).toEqual([65, 65, 65])
  })

  it('leaves a planned weight that is only shown as it was', () => {
    const plan = () => exercise(1, [asks(1, 5, 100), asks(2, 10, 100, { actual_weight: 0 })])
    const t = start({ ...plan(), sets: plan().sets.map((s) => ({ ...s, actual_weight: 0 })) })
    t.type(0, 120)
    expect(t.weights()).toEqual([120, 0])
    t.type(0, 80)
    expect(t.weights()).toEqual([80, 80])
  })

  it('leaves warm-ups out, and is the same for extra weight on a bodyweight lift', () => {
    const t = start({ ...exercise(1, [asks(1, 5), asks(2, 5, 0, { is_warmup: true }), asks(3, 12), asks(4, 6)]), exercise: { id: 1, name: 'Dips', equipment: 'body-only', tracking_type: 'weight_reps' } as never })
    t.type(0, 20)
    expect(t.weights()).toEqual([20, 0, 0, 20])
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

  it('takes back the one before at the first press when the exercise of the last ticked one has been removed', () => {
    const t = start(exercise(1, four()), exercise(2, four()))
    t.store().completeSet(0, 0)
    t.store().completeSet(1, 0)
    t.store().removeExercise(1)
    // One press, not one that only buzzes and then another.
    expect(t.store().undoLast()).toEqual({ exIdx: 0, setIdx: 0 })
    expect(t.done(0)[0]).toBe(false)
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
