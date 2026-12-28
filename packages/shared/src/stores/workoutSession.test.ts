import { createWorkoutSession, WORKOUT_SESSION_KEY, GYM_UI_KEY, PARKED_SESSIONS_KEY, REST_KEY } from './workoutSession'
import type { SessionOwner } from '../types'
import { utcOffsetMinutes } from '../utils/dateUtils'
import { createMemoryStorage } from '../testing/memoryStorage'

// Fresh store + storage per test — replaces the web test's localStorage.clear() +
// cancelSession() reset (a new factory instance starts empty by construction).
function setup(seed: Record<string, string> = {}) {
  const storage = createMemoryStorage(seed)
  const useStore = createWorkoutSession(storage)
  return { storage, useStore, store: () => useStore.getState() }
}

describe('a rest that ran out while the app was closed', () => {
  const session = JSON.stringify({ name: 'Day', client_id: 'c1', exercises: [{ exercise_id: 1, notes: '', sets: [{ uid: 'u1', set_number: 1, target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: true }] }] })
  const relaunch = async (endsAt: number) => {
    const made = setup({ [WORKOUT_SESSION_KEY]: session, [REST_KEY]: JSON.stringify({ rest_id: 'r', ends_at: endsAt, duration_sec: 90, after_set_uid: 'u1' }) })
    await made.store().hydrate()
    return made
  }

  it('is unseen until the workout screen says it was seen', async () => {
    const { store } = await relaunch(Date.now() - 60_000)
    expect(store().restUnseen).toBe(true)
    store().seeRest()
    expect(store().restUnseen).toBe(false)
    expect(store().restEndsAt).not.toBeNull()
  })

  it('a rest still running is not, and a new one forgets the old', async () => {
    expect((await relaunch(Date.now() + 60_000)).store().restUnseen).toBe(false)
    const { store } = await relaunch(Date.now() - 60_000)
    store().startRest(60, 0, 0)
    expect(store().restUnseen).toBe(false)
  })
})

describe('workoutSession rest timer', () => {
  it('startRest sets an absolute end timestamp + context', () => {
    const { store } = setup()
    const before = Date.now()
    store().startRest(90, 1, 2)
    const s = store()
    expect(s.restEndsAt!).toBeGreaterThanOrEqual(before + 90000 - 100)
    expect(s.restDurationSec).toBe(90)
    expect(s.restExIdx).toBe(1)
    expect(s.restSetIdx).toBe(2)
  })

  it('adjustRest extends, and clamps so it never goes below now', () => {
    const { store } = setup()
    store().startRest(60, 0, 0)
    const end1 = store().restEndsAt!
    store().adjustRest(15)
    expect(store().restEndsAt!).toBeGreaterThan(end1)
    store().adjustRest(-9999)
    expect(store().restEndsAt!).toBeGreaterThanOrEqual(Date.now() - 100)
  })

  it('clearRest + cancelSession null all rest fields', () => {
    const { store } = setup()
    store().startRest(60, 0, 0)
    store().clearRest()
    expect(store().restEndsAt).toBeNull()
    expect(store().restDurationSec).toBeNull()
    store().startRest(60, 0, 0)
    store().cancelSession()
    expect(store().restEndsAt).toBeNull()
  })

  it('pauseRest parks the remaining time and stops the live countdown', () => {
    const { store } = setup()
    store().startRest(60, 0, 0)
    store().pauseRest()
    const s = store()
    expect(s.restEndsAt).toBeNull() // live countdown frozen
    expect(s.restPausedRemainingMs!).toBeGreaterThan(59000)
    expect(s.restPausedRemainingMs!).toBeLessThanOrEqual(60000)
  })

  it('resumeRest restores a live end stamp from the parked time', () => {
    const { store } = setup()
    store().startRest(60, 0, 0)
    store().pauseRest()
    const parked = store().restPausedRemainingMs!
    store().resumeRest()
    const s = store()
    expect(s.restPausedRemainingMs).toBeNull()
    expect(s.restEndsAt!).toBeGreaterThanOrEqual(Date.now() + parked - 100)
  })

  it('adjustRest shifts the parked time while paused', () => {
    const { store } = setup()
    store().startRest(60, 0, 0)
    store().pauseRest()
    const parked = store().restPausedRemainingMs!
    store().adjustRest(15)
    expect(store().restPausedRemainingMs!).toBeGreaterThanOrEqual(parked + 15000 - 50)
    expect(store().restDurationSec).toBe(75)
  })

  it('startRest clears any prior paused state', () => {
    const { store } = setup()
    store().startRest(60, 0, 0)
    store().pauseRest()
    store().startRest(90, 1, 1)
    expect(store().restPausedRemainingMs).toBeNull()
    expect(store().restEndsAt).not.toBeNull()
  })

  it('adjustRest to 0 while paused finishes the rest (no stuck 0:00 · paused)', () => {
    const { store } = setup()
    store().startRest(10, 0, 0)
    store().pauseRest()
    store().adjustRest(-15) // parked 10s − 15s ≤ 0
    const s = store()
    expect(s.restPausedRemainingMs).toBeNull() // unpaused
    expect(s.restEndsAt!).toBeLessThanOrEqual(Date.now() + 1) // countdown reads 0 → done
  })

  it('removeExercise clears the rest so a stale positional restExIdx cannot mislead', () => {
    const { store } = setup()
    store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: '', sets: [{ set_number: 1 }] },
      { exercise_id: 2, exercise: { id: 2, name: 'B' }, notes: '', sets: [{ set_number: 1 }] },
    ] as any)
    store().startRest(60, 0, 0)
    store().removeExercise(1)
    expect(store().restEndsAt).toBeNull()
    expect(store().restExIdx).toBeNull()
  })

  const rows = () => [
    { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: '', sets: [{ set_number: 1, completed: true }, { set_number: 2, completed: true }, { set_number: 3 }, { set_number: 4 }] },
  ] as any

  it('removeSet keeps the rest with its set, which moves up with the ones before it gone', () => {
    const { store } = setup()
    store().startSession('T', rows())
    store().startRest(60, 0, 1)
    store().removeSet(0, 3)
    expect(store().restSetIdx).toBe(1)
    store().removeSet(0, 0)
    expect(store().restSetIdx).toBe(0)
    expect(store().restEndsAt).not.toBeNull()
  })

  it('removeSet ends the rest with its own set, or with nothing left to do', () => {
    const a = setup()
    a.store().startSession('T', rows())
    a.store().startRest(60, 0, 1)
    a.store().removeSet(0, 1)
    expect(a.store().restEndsAt).toBeNull()
    const b = setup()
    b.store().startSession('T', rows())
    b.store().startRest(60, 0, 1)
    b.store().removeSet(0, 3)
    b.store().removeSet(0, 2)
    expect(b.store().restEndsAt).toBeNull()
  })

  it('rest state is never written into the workout itself', async () => {
    const { store, storage } = setup()
    store().startSession('T', [])
    store().startRest(90, 0, 0)
    const raw = (await storage.get(WORKOUT_SESSION_KEY))!
    expect(raw).not.toContain('restEndsAt')
    expect(raw).not.toContain('restDurationSec')
  })
})

describe('workoutSession rest after the app was killed', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0))
  // A second store on the same storage is the app started again.
  const relaunch = async (storage: ReturnType<typeof createMemoryStorage>) => {
    await settle()
    const next = createWorkoutSession(storage)
    await next.getState().hydrate()
    return next.getState()
  }
  const running = () => {
    const r = setup()
    // The rest is kept by the set it follows, so the set has to be there.
    const sets = () => [1, 2, 3].map((n) => ({ set_number: n, target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false }))
    r.store().startSession('T', [1, 2].map((id) => ({ exercise_id: id, notes: '', sets: sets() })) as never)
    r.store().startRest(90, 1, 2)
    return r
  }

  it('goes on from the same end time', async () => {
    const { store, storage } = running()
    const after = await relaunch(storage)
    expect(after).toMatchObject({ restEndsAt: store().restEndsAt, restDurationSec: 90, restExIdx: 1, restSetIdx: 2 })
  })

  it('comes back over when its time ran out meanwhile', async () => {
    const { store, storage } = running()
    const endsAt = store().restEndsAt!
    await settle()
    const now = jest.spyOn(Date, 'now').mockReturnValue(endsAt + 60_000)
    const after = await relaunch(storage)
    now.mockRestore()
    expect(after.restEndsAt).toBe(endsAt)
  })

  it('never has more left than its length, after a clock set back', async () => {
    const { storage } = running()
    await settle()
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() - 3_600_000)
    const after = await relaunch(storage)
    expect(after.restEndsAt).toBe(Date.now() + 90_000)
    now.mockRestore()
  })

  it('keeps a length changed while it runs', async () => {
    const { store, storage } = running()
    store().adjustRest(15)
    const after = await relaunch(storage)
    expect(after).toMatchObject({ restEndsAt: store().restEndsAt, restDurationSec: 105 })
  })

  it('stays paused with the time it had left', async () => {
    const { store, storage } = running()
    store().pauseRest()
    const after = await relaunch(storage)
    expect(after.restEndsAt).toBeNull()
    expect(after.restPausedRemainingMs).toBe(store().restPausedRemainingMs)
  })

  it('is gone once skipped, and never given to another workout', async () => {
    const skipped = running()
    skipped.store().clearRest()
    expect((await relaunch(skipped.storage)).restEndsAt).toBeNull()
    const other = running()
    await settle()
    const session = JSON.parse((await other.storage.get(WORKOUT_SESSION_KEY))!)
    // Another workout has sets of its own: the rest is tied to the set it follows.
    const exercises = session.exercises.map((e: { sets: object[] }) => ({ ...e, sets: e.sets.map((x, i) => ({ ...x, uid: `other-${i}` })) }))
    await other.storage.set(WORKOUT_SESSION_KEY, JSON.stringify({ ...session, client_id: 'another', exercises }))
    expect((await relaunch(other.storage)).restEndsAt).toBeNull()
  })
})

describe('workoutSession moveExercise (#166)', () => {
  const three = () => [
    { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: 'a', sets: [{ set_number: 1, actual_reps: 5, completed: true }] },
    { exercise_id: 2, exercise: { id: 2, name: 'B' }, notes: '', sets: [{ set_number: 1, completed: true }, { set_number: 2 }] },
    { exercise_id: 3, exercise: { id: 3, name: 'C' }, notes: '', sets: [{ set_number: 1, completed: true }] },
  ] as any

  it('reorders the exercises with their sets and notes, and persists the new order', async () => {
    const { store, storage } = setup()
    store().startSession('T', three())
    store().moveExercise(0, 2)
    const ids = store().session!.exercises.map((e) => e.exercise_id)
    expect(ids).toEqual([2, 3, 1])
    expect(store().session!.exercises[2]).toMatchObject({ notes: 'a', sets: [{ actual_reps: 5, completed: true }] })
    const saved = JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!)
    expect(saved.exercises.map((e: any) => e.exercise_id)).toEqual([2, 3, 1])
    expect(store().buildPayload().exercises.map((e: any) => e.exercise_id)).toEqual([2, 3, 1])
  })

  it('keeps a running rest on the exercise it belongs to', () => {
    const { store } = setup()
    store().startSession('T', three())
    store().startRest(60, 1, 1)
    store().moveExercise(1, 0)
    expect(store().restEndsAt).not.toBeNull()
    expect(store().restExIdx).toBe(0)
    expect(store().restSetIdx).toBe(1)
  })

  it('keeps the gym screen on the exercise it was showing, and persists that', async () => {
    const { store, storage } = setup()
    store().startSession('T', three())
    store().setGymState('exercise', 2, 0)
    store().moveExercise(0, 2)
    expect(store().gymExIdx).toBe(1)
    expect(JSON.parse((await storage.get(GYM_UI_KEY))!)).toMatchObject({ phase: 'exercise', exIdx: 1 })
  })

  it('ignores an out-of-range or no-op move', () => {
    const { store } = setup()
    store().startSession('T', three())
    const before = store().session
    store().moveExercise(0, 0)
    store().moveExercise(2, 3)
    store().moveExercise(-1, 0)
    expect(store().session).toBe(before)
  })
})

describe('workoutSession buildPayload — auto-progression (#40)', () => {
  it('carries program_id and per-set program_set_id for a routine-sourced session', () => {
    const { store } = setup()
    store().startSession('Push A', [
      {
        exercise_id: 1, exercise: { id: 1, name: 'Bench' }, notes: '',
        sets: [
          { set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 105, completed: true, program_set_id: 11 },
          { set_number: 2, target_reps: 5, target_weight: 100, actual_reps: 6, actual_weight: 100, completed: true, program_set_id: 12 },
        ],
      },
    ] as any, 7, 3)
    const payload = store().buildPayload()
    expect(payload.program_id).toBe(7)
    // WHICH cycle day this session was — the server's due-day tracker keys off it.
    expect(payload.program_day_id).toBe(3)
    expect(payload.exercises[0].sets[0].program_set_id).toBe(11)
    expect(payload.exercises[0].sets[1].program_set_id).toBe(12)
    // logged actuals are what the backend compares against the target
    expect(payload.exercises[0].sets[0].weight).toBe(105)
    expect(payload.exercises[0].sets[1].reps).toBe(6)
  })

  it('freestyle session sends null program_id and null program_set_id (no progression)', () => {
    const { store } = setup()
    store().startSession('Freestyle', [
      { exercise_id: 1, exercise: { id: 1, name: 'Bench' }, notes: '',
        sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: true }] },
    ] as any)
    const payload = store().buildPayload()
    expect(payload.program_id).toBeNull()
    expect(payload.program_day_id).toBeNull()
    expect(payload.exercises[0].sets[0].program_set_id).toBeNull()
  })

  it('blank actuals fall back to target so logged == target → no false progression', () => {
    const { store } = setup()
    store().startSession('Push A', [
      { exercise_id: 1, exercise: { id: 1, name: 'Bench' }, notes: '',
        sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: true, program_set_id: 11 }] },
    ] as any, 7)
    const payload = store().buildPayload()
    expect(payload.exercises[0].sets[0].reps).toBe(5)
    expect(payload.exercises[0].sets[0].weight).toBe(100)
  })
})

describe('workoutSession buildPayload — only completed sets are saved', () => {
  const set = (n: number, completed: boolean, extra: object = {}) =>
    ({ set_number: n, target_reps: 5, target_weight: 100, actual_reps: 0, actual_weight: 0, completed, ...extra })

  it('drops unticked sets, renumbers the kept ones and omits exercises with none', () => {
    const { store } = setup()
    store().startSession('Push A', [
      { exercise_id: 1, exercise: { id: 1, name: 'Bench' }, notes: '', rest_seconds: 90,
        sets: [set(1, false, { program_set_id: 11 }), set(2, true, { actual_reps: 6, actual_weight: 105, program_set_id: 12 }), set(3, false, { program_set_id: 13 })] },
      { exercise_id: 2, exercise: { id: 2, name: 'Fly' }, notes: '', sets: [set(1, false), set(2, false)] },
    ] as any, 7)
    const payload = store().buildPayload()
    expect(payload.exercises).toHaveLength(1)
    expect(payload.exercises[0]).toMatchObject({ exercise_id: 1, rest_seconds: 90 })
    expect(payload.exercises[0].sets).toEqual([{ set_number: 1, reps: 6, weight: 105, program_set_id: 12 }])
  })

  it('a ticked set with empty fields saves the target', () => {
    const { store } = setup()
    store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: '', sets: [set(1, true), set(2, false)] },
    ] as any)
    expect(store().buildPayload().exercises[0].sets).toEqual([{ set_number: 1, reps: 5, weight: 100, program_set_id: null }])
  })

  it('forwards is_warmup, rpe, duration and distance when present, omits them when absent', () => {
    const { store } = setup()
    store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: '',
        sets: [set(1, true, { is_warmup: true, rpe: 8.5, duration: 90, distance: 400 }), set(2, true)] },
    ] as any)
    const [a, b] = store().buildPayload().exercises[0].sets
    expect(a).toMatchObject({ is_warmup: true, rpe: 8.5, duration: 90, distance: 400 })
    expect(Object.keys(b).sort()).toEqual(['program_set_id', 'reps', 'set_number', 'weight'])
  })

  it('sends no exercises when nothing is ticked', () => {
    const { store } = setup()
    store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: '', sets: [set(1, false)] },
    ] as any)
    expect(store().buildPayload().exercises).toEqual([])
  })
})

describe('workoutSession supersets (#227)', () => {
  const ex = (id: number, group?: number | null, done = true) => ({
    exercise_id: id, exercise: { id, name: `E${id}` }, notes: '', superset_group: group,
    sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 100, completed: done }],
  }) as any
  const groups = (store: () => any) => store().session!.exercises.map((e: any) => e.superset_group ?? null)

  it('linkWithNext / unlinkFromNext update and persist the session', async () => {
    const { store, storage } = setup()
    store().startSession('T', [ex(1), ex(2), ex(3)])
    store().linkWithNext(0)
    expect(groups(store)).toEqual([1, 1, null])
    expect(JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!).exercises.map((e: any) => e.superset_group ?? null)).toEqual([1, 1, null])
    store().linkWithNext(1)
    expect(groups(store)).toEqual([1, 1, 1])
    store().unlinkFromNext(0)
    expect(groups(store)).toEqual([null, 1, 1])
  })

  it('does nothing without a session', () => {
    const { store } = setup()
    store().linkWithNext(0)
    store().unlinkFromNext(0)
    expect(store().session).toBeNull()
  })

  it('moving a member out of its run unlinks it and dissolves the partner', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 1), ex(2, 1), ex(3, null)])
    store().moveExercise(0, 2)
    expect(store().session!.exercises.map((e) => e.exercise_id)).toEqual([2, 3, 1])
    expect(groups(store)).toEqual([null, null, null])
  })

  it('moving a row into the middle of a run splits the run', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 1), ex(2, 1), ex(3, 1), ex(4, null)])
    store().moveExercise(3, 1)
    expect(store().session!.exercises.map((e) => e.exercise_id)).toEqual([1, 4, 2, 3])
    expect(groups(store)).toEqual([null, null, 1, 1])
  })

  it('moving a member within its own run keeps the group', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 1), ex(2, 1), ex(3, 1)])
    store().moveExercise(0, 1)
    expect(store().session!.exercises.map((e) => e.exercise_id)).toEqual([2, 1, 3])
    expect(groups(store)).toEqual([1, 1, 1])
  })

  it('removeSet mid-round keeps the group and re-targets the round', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 1), ex(2, 1)])
    store().removeSet(1, 0)
    expect(groups(store)).toEqual([1, 1])
    expect(store().session!.exercises[1].sets.length).toBe(store().session!.exercises[0].sets.length - 1)
  })

  it('removing a member dissolves a pair but keeps a tri-set as a pair', () => {
    const a = setup()
    a.store().startSession('T', [ex(1, 1), ex(2, 1)])
    a.store().removeExercise(0)
    expect(groups(a.store)).toEqual([null])
    const b = setup()
    b.store().startSession('T', [ex(1, 1), ex(2, 1), ex(3, 1)])
    b.store().removeExercise(2)
    expect(groups(b.store)).toEqual([1, 1])
  })

  it('addExercise normalises', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 4)])
    store().addExercise(ex(2, 4))
    expect(groups(store)).toEqual([1, 1])
  })

  it('buildPayload sends superset_group, with an explicit null for ungrouped', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 1), ex(2, 1), ex(3, undefined)])
    expect(store().buildPayload().exercises.map((e: any) => e.superset_group ?? null)).toEqual([1, 1, null])
  })

  it('buildPayload dissolves a group whose partner has no completed sets', () => {
    const { store } = setup()
    store().startSession('T', [ex(1, 1), ex(2, 1, false), ex(3, 2), ex(4, 2)])
    const out = store().buildPayload().exercises
    expect(out.map((e: any) => e.exercise_id)).toEqual([1, 3, 4])
    expect(out.map((e: any) => e.superset_group)).toEqual([null, 1, 1])
  })

  it('hydrates an old session without the field', async () => {
    const old = { name: 'Old', started_at: '2026-07-01T10:00:00Z', exercises: [{ exercise_id: 1, exercise: {}, notes: '', sets: [{ completed: true }] }] }
    const { store } = setup({ [WORKOUT_SESSION_KEY]: JSON.stringify(old) })
    await store().hydrate()
    store().linkWithNext(0)
    expect(store().session!.exercises[0].superset_group).toBeUndefined()
    expect(store().buildPayload().exercises[0].superset_group).toBeNull()
  })
})

// NEW (mobile-only): the async-hydrate adaptation has its own behavior to pin.
describe('workoutSession hydrate (async storage adaptation)', () => {
  it('starts empty and un-hydrated; hydrate() restores seeded session + gym UI', async () => {
    const session = { name: 'Push A', started_at: '2026-07-01T10:00:00Z', exercises: [], program_id: 7 }
    const { store } = setup({
      [WORKOUT_SESSION_KEY]: JSON.stringify(session),
      [GYM_UI_KEY]: JSON.stringify({ phase: 'exercise', exIdx: 2, setIdx: 1 }),
    })
    expect(store().isHydrated).toBe(false)
    expect(store().session).toBeNull()
    await store().hydrate()
    const s = store()
    expect(s.isHydrated).toBe(true)
    expect(s.session?.name).toBe('Push A')
    expect(s.session?.program_id).toBe(7)
    expect(s.gymPhase).toBe('exercise')
    expect(s.gymExIdx).toBe(2)
    expect(s.gymSetIdx).toBe(1)
    // gymOpen is per-launch UI, never restored
    expect(s.gymOpen).toBe(false)
  })

  it('hydrate() with empty/corrupt storage falls back to defaults', async () => {
    const { store } = setup({ [WORKOUT_SESSION_KEY]: 'not-json{', [GYM_UI_KEY]: 'also-bad{' })
    await store().hydrate()
    const s = store()
    expect(s.isHydrated).toBe(true)
    expect(s.session).toBeNull()
    expect(s.gymPhase).toBe('exercise')
  })

  // Valid JSON of the WRONG SHAPE used to sail past the JSON.parse try/catch and kill
  // the first consumer that walked it — a white screen on boot, still signed in, with
  // no in-app way out (a user cannot clear their own localStorage). Each of these was
  // reproduced against the running web app before the guard went in.
  it.each([
    ['a bare string', '"hello"'],
    ['an array', '[1,2,3]'],
    ['an object with no exercises', '{"name":"X"}'],
    ['exercises explicitly null', '{"name":"X","exercises":null}'],
    ['exercises holding non-objects', '{"name":"X","exercises":[1,2]}'],
    ['an exercise with no sets', '{"name":"X","exercises":[{"exercise_id":1}]}'],
    ['a nameless session', '{"exercises":[]}'],
    ['the literal null', 'null'],
  ])('hydrate() discards a session that is %s', async (_label, raw) => {
    const { store } = setup({ [WORKOUT_SESSION_KEY]: raw })
    await store().hydrate()
    expect(store().session).toBeNull()
    expect(store().isHydrated).toBe(true)
  })

  it('hydrate() keeps a well-shaped session with exercises and sets', async () => {
    const session = {
      name: 'Push A', started_at: '2026-07-01T10:00:00Z',
      exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Bench' }, notes: '', sets: [] }],
    }
    const { store } = setup({ [WORKOUT_SESSION_KEY]: JSON.stringify(session) })
    await store().hydrate()
    expect(store().session?.exercises).toHaveLength(1)
  })

  it('hydrate() clears an unreadable session from storage so the next boot is clean', async () => {
    const { store, storage } = setup({ [WORKOUT_SESSION_KEY]: '{"name":"X"}' })
    await store().hydrate()
    expect(await storage.get(WORKOUT_SESSION_KEY)).toBeNull()
  })

  it('hydrate() does not clear storage when there was nothing to read', async () => {
    const { store, storage } = setup()
    const removed: string[] = []
    const realRemove = storage.remove.bind(storage)
    storage.remove = async (k: string) => { removed.push(k); return realRemove(k) }
    await store().hydrate()
    expect(removed).not.toContain(WORKOUT_SESSION_KEY)
  })

  // Same class, on the gym UI blob: a bad phase drove an unrenderable screen and a
  // non-integer index read undefined off the exercises array.
  // Each bad field falls back on its own — an unreadable phase does not discard indices
  // that were perfectly good, which is what makes this a fallback and not a reset.
  it.each([
    ['a bare string', '"hello"', 'exercise', 0, 0],
    ['an unknown phase', '{"phase":"nope","exIdx":2,"setIdx":1}', 'exercise', 2, 1],
    ['a non-integer index', '{"phase":"exercise","exIdx":1.5,"setIdx":-3}', 'exercise', 0, 0],
  ])('hydrate() falls back on gym UI that is %s', async (_l, raw, phase, exIdx, setIdx) => {
    const { store } = setup({ [GYM_UI_KEY]: raw })
    await store().hydrate()
    expect(store().gymPhase).toBe(phase)
    expect(store().gymExIdx).toBe(exIdx)
    expect(store().gymSetIdx).toBe(setIdx)
  })

  it('hydrate() never resurrects rest-timer state', async () => {
    const { store } = setup({
      // Even if a rogue writer stuffed rest fields into the session blob, they are
      // not store fields — rest state must stay cleared after hydration.
      [WORKOUT_SESSION_KEY]: JSON.stringify({ name: 'T', started_at: '2026-07-01T10:00:00Z', exercises: [] }),
    })
    await store().hydrate()
    expect(store().restEndsAt).toBeNull()
    expect(store().restPausedRemainingMs).toBeNull()
    expect(store().restExIdx).toBeNull()
  })

  it('mutating actions persist through the adapter without awaiting', async () => {
    const { store, storage } = setup()
    store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'A' }, notes: '',
        sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: false }] },
    ] as any)
    store().updateSet(0, 0, 'actual_reps', 8)
    const persisted = JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!)
    expect(persisted.exercises[0].sets[0].actual_reps).toBe(8)
    store().cancelSession()
    expect(await storage.get(WORKOUT_SESSION_KEY)).toBeNull()
    expect(await storage.get(GYM_UI_KEY)).toBeNull()
  })
})

describe('workoutSession tracking types and the set stopwatch (cardio #165)', () => {
  const blank = { target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0 }
  const seed = (type?: string, sets: object[] = [{ set_number: 1, ...blank, completed: false }]) => {
    const ctx = setup()
    ctx.store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'X', ...(type && { tracking_type: type }) }, notes: '', sets },
      { exercise_id: 2, exercise: { id: 2, name: 'Y' }, notes: '', sets: [{ set_number: 1, ...blank, completed: false }] },
    ] as any)
    return ctx
  }

  it('buildPayload omits reps for time types and keeps logged time sets', () => {
    const { store } = seed('time', [{ set_number: 1, ...blank, completed: true, duration: 90 }])
    expect(store().buildPayload().exercises[0].sets).toEqual([{ set_number: 1, duration: 90, program_set_id: null }])
    const run = seed('distance_time', [{ set_number: 1, ...blank, completed: true, duration: 1500, distance: 5000 }])
    expect(run.store().buildPayload().exercises[0].sets[0]).toEqual({ set_number: 1, duration: 1500, distance: 5000, program_set_id: null })
    const tw = seed('time_weight', [{ set_number: 1, ...blank, actual_weight: 45, completed: true, duration: 30 }])
    expect(tw.store().buildPayload().exercises[0].sets[0]).toEqual({ set_number: 1, weight: 45, duration: 30, program_set_id: null })
    const reps = seed('reps', [{ set_number: 1, ...blank, actual_reps: 12, actual_weight: 9, completed: true }])
    expect(reps.store().buildPayload().exercises[0].sets[0]).toEqual({ set_number: 1, reps: 12, program_set_id: null })
  })

  it('buildPayload: session exercise without tracking_type behaves as weight_reps', () => {
    const { store } = seed(undefined, [{ set_number: 1, ...blank, actual_reps: 5, actual_weight: 100, completed: true }])
    expect(store().buildPayload().exercises[0].sets).toEqual([{ set_number: 1, reps: 5, weight: 100, program_set_id: null }])
  })

  it('addSet leaves duration and distance empty, whatever the previous set held', () => {
    const { store } = seed('distance_time', [{ set_number: 1, ...blank, completed: true, duration: 600, distance: 1609, rpe: 8 }])
    store().addSet(0)
    const added = store().session!.exercises[0].sets[1]
    expect(added).toMatchObject({ set_number: 2, completed: false, is_warmup: false })
    expect(added.duration).toBeUndefined()
    expect(added.distance).toBeUndefined()
    expect(added.rpe).toBeUndefined()
  })

  it('stopSetTimer writes elapsed seconds from the stamp', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].timer_started_at).toEqual(expect.any(Number))
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 62_400
    store().stopSetTimer(0, 0)
    const s = store().session!.exercises[0].sets[0]
    expect(s.duration).toBe(62)
    expect(s.timer_started_at).toBeUndefined()
  })

  it('stopSetTimer caps at a day', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 3 * 86_400_000
    store().stopSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].duration).toBe(86_400)
  })

  it('start, stop, start again resumes: the first run is not discarded', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 30_000
    store().stopSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].duration).toBe(30)
    store().startSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].duration).toBe(30)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 15_000
    store().stopSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].duration).toBe(45)
  })

  it('starting a set that is already running keeps its stamp', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    const stamp = Date.now() - 5_000
    store().session!.exercises[0].sets[0].timer_started_at = stamp
    store().startSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].timer_started_at).toBe(stamp)
  })

  it('completing a running set adds to the time already on it', () => {
    const { store } = seed('time', [{ set_number: 1, ...blank, completed: false, duration: 20 }])
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 10_000
    store().completeSet(0, 0)
    expect(store().session!.exercises[0].sets[0]).toMatchObject({ duration: 30, completed: true })
  })

  it('starting another set timer keeps the elapsed time of the one it stops', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 12_000
    store().startSetTimer(1, 0)
    expect(store().session!.exercises[0].sets[0]).toMatchObject({ duration: 12 })
    expect(store().session!.exercises[0].sets[0].timer_started_at).toBeUndefined()
  })

  it('accumulating still stops at a day', () => {
    const { store } = seed('time', [{ set_number: 1, ...blank, completed: false, duration: 86_000 }])
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 3_600_000
    store().stopSetTimer(0, 0)
    expect(store().session!.exercises[0].sets[0].duration).toBe(86_400)
  })

  it('setExerciseTrackingType: the running session takes the new type, logged values stay', () => {
    const { store } = seed('weight_reps', [{ set_number: 1, ...blank, actual_reps: 5, actual_weight: 100, completed: true }])
    store().setExerciseTrackingType(1, 'time')
    const ex = store().session!.exercises
    expect(ex[0].exercise.tracking_type).toBe('time')
    expect(ex[0].sets[0]).toMatchObject({ actual_reps: 5, actual_weight: 100, completed: true })
    expect(ex[1].exercise.tracking_type).toBeUndefined()
  })

  it('setExerciseTrackingType drops a stopwatch the new type has no field for, keeps one it has', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().setExerciseTrackingType(1, 'distance_time')
    expect(store().session!.exercises[0].sets[0].timer_started_at).toEqual(expect.any(Number))
    store().setExerciseTrackingType(1, 'reps')
    expect(store().session!.exercises[0].sets[0].timer_started_at).toBeUndefined()
  })

  it('setExerciseTrackingType: another exercise, or no session, changes nothing', () => {
    const { store } = seed('time')
    const before = store().session
    store().setExerciseTrackingType(99, 'reps')
    expect(store().session).toBe(before)
    store().cancelSession()
    expect(() => store().setExerciseTrackingType(1, 'reps')).not.toThrow()
  })

  it('starting a set timer stops another and clears rest', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().startSetTimer(1, 0)
    const [a, b] = [store().session!.exercises[0].sets[0], store().session!.exercises[1].sets[0]]
    expect(a.timer_started_at).toBeUndefined()
    expect(b.timer_started_at).toEqual(expect.any(Number))
    store().cancelSession()
    const r = seed('time')
    r.store().startRest(60, 0, 0)
    r.store().startSetTimer(0, 0)
    expect(r.store().restEndsAt).toBeNull()
  })

  it('no rest starts while a set timer runs', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().startRest(60, 1, 0)
    expect(store().restEndsAt).toBeNull()
  })

  it('completing a set with a running timer stops it first, and never sends the stamp', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 30_000
    store().completeSet(0, 0)
    const s = store().session!.exercises[0].sets[0]
    expect(s).toMatchObject({ completed: true, duration: 30 })
    expect(s.timer_started_at).toBeUndefined()
    expect(JSON.stringify(store().buildPayload())).not.toContain('timer_started_at')
  })

  it('timer on A, tick B: A\'s duration is written, A\'s stamp cleared, rest starts', () => {
    const { store } = seed('time')
    store().startSetTimer(0, 0)
    store().session!.exercises[0].sets[0].timer_started_at = Date.now() - 45_000
    store().completeSet(1, 0)
    const [a, b] = [store().session!.exercises[0].sets[0], store().session!.exercises[1].sets[0]]
    expect(a.timer_started_at).toBeUndefined()
    expect(a.duration).toBe(45)
    expect(a.completed).toBe(false)
    expect(b.completed).toBe(true)
    store().startRest(60, 1, 0)
    expect(store().restEndsAt).not.toBeNull()
  })

  it('buildPayload drops a ticked time or distance set with nothing logged', () => {
    const empty = seed('distance_time', [
      { set_number: 1, ...blank, completed: true },
      { set_number: 2, ...blank, completed: true, distance: 800 },
    ])
    expect(empty.store().buildPayload().exercises[0].sets).toEqual([{ set_number: 1, distance: 800, program_set_id: null }])
    const none = seed('time', [{ set_number: 1, ...blank, completed: true, duration: 0 }])
    expect(none.store().buildPayload().exercises).toEqual([])
    const lift = seed(undefined, [{ set_number: 1, ...blank, completed: true }])
    expect(lift.store().buildPayload().exercises[0].sets).toHaveLength(1)
  })
})

describe('workoutSession timed targets', () => {
  const hold = { set_number: 1, target_reps: 0, target_weight: 0, target_duration: 20, actual_reps: 0, actual_weight: 0, completed: false }
  const seed = (type: string, set: object) => {
    const ctx = setup()
    ctx.store().startSession('T', [{ exercise_id: 1, exercise: { id: 1, name: 'Plank', tracking_type: type }, notes: '', sets: [set] }] as any)
    return ctx
  }

  it('a ticked hold left empty is saved as its target, and a logged time wins', () => {
    const a = seed('time', { ...hold, completed: true })
    expect(a.store().buildPayload().exercises[0].sets[0].duration).toBe(20)
    a.store().updateSet(0, 0, 'duration', 35)
    expect(a.store().buildPayload().exercises[0].sets[0].duration).toBe(35)
  })

  it('a distance logged without its time does not claim the target time', () => {
    const s = seed('distance_time', { ...hold, target_distance: 1000, completed: true, distance: 800 })
    expect(s.store().buildPayload().exercises[0].sets[0]).toEqual({ set_number: 1, distance: 800, program_set_id: null })
  })

  it('an added set asks for the same time', () => {
    const s = seed('time', hold)
    s.store().addSet(0)
    expect(s.store().session!.exercises[0].sets[1]).toMatchObject({ target_duration: 20, completed: false })
  })
})

describe('workoutSession start', () => {
  const start = (lifter?: () => { finished: number | null; experience: string | undefined }) => {
    const useStore = createWorkoutSession(createMemoryStorage(), { lifter })
    useStore.getState().startSession('Plan \u2014 A', [], 1, 2, { day_name: 'A', next_day_name: 'B' })
    return useStore.getState()
  }

  it('keeps who started it and what the plan has next, off the payload', () => {
    const s = start(() => ({ finished: 0, experience: 'experienced' }))
    expect(s.session).toMatchObject({ finished_before: 0, experience: 'experienced', plan: { day_name: 'A', next_day_name: 'B' } })
    for (const own of ['finished_before', 'experience', 'plan']) expect(s.buildPayload()).not.toHaveProperty(own)
  })

  it('says nothing about what it does not know, which is not the same as "never asked"', () => {
    for (const s of [start(() => ({ finished: null, experience: undefined })), start()]) {
      expect(s.session).not.toHaveProperty('finished_before')
      expect(s.session).not.toHaveProperty('experience')
    }
    expect(start(() => ({ finished: 0, experience: '' })).session).toHaveProperty('experience', '')
  })

  it('fillInstructions gives the how-to only to exercises that came without one', () => {
    const useStore = createWorkoutSession(createMemoryStorage())
    const ex = (id: number, instructions?: string[]) => ({ exercise_id: id, exercise: { id, name: `E${id}`, instructions }, notes: '', sets: [] })
    useStore.getState().startSession('T', [ex(1, []), ex(2, ['Own.']), ex(3)] as any)
    useStore.getState().fillInstructions(new Map([[1, ['A.']], [2, ['B.']], [3, []]]))
    expect(useStore.getState().session!.exercises.map((e) => e.exercise.instructions)).toEqual([['A.'], ['Own.'], undefined])
  })

  it('fillInstructions also gives the end picture to an exercise that lacks it', () => {
    const useStore = createWorkoutSession(createMemoryStorage())
    const ex = (id: number, image_url_end?: string) => ({ exercise_id: id, exercise: { id, name: `E${id}`, instructions: ['Own.'], image_url_end }, notes: '', sets: [] })
    useStore.getState().startSession('T', [ex(1), ex(2, 'kept.jpg'), ex(3)] as any)
    useStore.getState().fillInstructions(new Map(), new Map([[1, 'end.jpg'], [2, 'other.jpg']]))
    expect(useStore.getState().session!.exercises.map((e) => e.exercise.image_url_end)).toEqual(['end.jpg', 'kept.jpg', undefined])
  })
})

describe('workoutSession set options (warm-up and RPE)', () => {
  const blank = { target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false }
  const seed = () => {
    const ctx = setup()
    ctx.store().startSession('T', [
      { exercise_id: 1, exercise: { id: 1, name: 'X' }, notes: '', sets: [{ set_number: 1, ...blank }, { set_number: 2, ...blank }, { set_number: 3, ...blank }] },
    ] as any)
    return ctx
  }
  const sets = (store: () => { session: any }) => store().session!.exercises[0].sets as { set_number: number; is_warmup?: boolean; rpe?: number }[]

  it('setWarmup flips the flag without renumbering or reordering', () => {
    const { store } = seed()
    store().setWarmup(0, 1, true)
    expect(sets(store).map((s) => s.set_number)).toEqual([1, 2, 3])
    expect(sets(store).map((s) => !!s.is_warmup)).toEqual([false, true, false])
    store().setWarmup(0, 1, false)
    expect(sets(store)[1].is_warmup).toBe(false)
  })

  it('setRpe rounds to a half step, clamps to 0..10 and deletes the key when cleared', () => {
    const { store } = seed()
    store().setRpe(0, 0, 8.3)
    expect(sets(store)[0].rpe).toBe(8.5)
    store().setRpe(0, 0, 14)
    expect(sets(store)[0].rpe).toBe(10)
    store().setRpe(0, 0, undefined)
    expect('rpe' in sets(store)[0]).toBe(false)
    store().setRpe(0, 2, 0)
    expect('rpe' in sets(store)[2]).toBe(false)
  })

  it('persists the change', async () => {
    const { store, storage } = seed()
    store().setRpe(0, 0, 7)
    expect(JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!).exercises[0].sets[0].rpe).toBe(7)
  })

  it('buildPayload sends warm-up and RPE, and never a cleared RPE as 0', () => {
    const { store } = seed()
    store().completeSet(0, 0)
    store().completeSet(0, 1)
    store().setWarmup(0, 0, true)
    store().setRpe(0, 1, 8.5)
    store().setRpe(0, 0, 9)
    store().setRpe(0, 0, undefined)
    const out = store().buildPayload().exercises[0].sets
    expect(out[0]).toMatchObject({ is_warmup: true })
    expect('rpe' in out[0]).toBe(false)
    expect(out[1].rpe).toBe(8.5)
  })

  it('addSet starts from the last working set, not a warm-up', () => {
    const { store } = seed()
    store().updateSet(0, 0, 'actual_weight', 100)
    store().updateSet(0, 1, 'actual_weight', 100)
    store().updateSet(0, 2, 'actual_weight', 40)
    store().setWarmup(0, 2, true)
    store().addSet(0)
    expect(store().session!.exercises[0].sets[3].actual_weight).toBe(100)
    expect(store().session!.exercises[0].sets[3].is_warmup).toBe(false)
  })

  it('addSet falls back to the last set when every set is a warm-up', () => {
    const { store } = seed()
    for (let i = 0; i < 3; i++) store().setWarmup(0, i, true)
    store().updateSet(0, 2, 'actual_weight', 30)
    store().addSet(0)
    expect(store().session!.exercises[0].sets[3].actual_weight).toBe(30)
  })
})

describe('workoutSession client id and offset', () => {
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  const done = [{
    exercise_id: 1, exercise: { id: 1, name: 'Bench' }, notes: '',
    sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 100, completed: true }],
  }] as any

  it('startSession assigns a client_id and the offset', () => {
    const { store } = setup()
    store().startSession('A', done)
    const first = store().session!
    expect(first.client_id).toMatch(ID)
    expect(first.tz_offset_minutes).toBe(utcOffsetMinutes())
    store().cancelSession()
    store().startSession('B', done)
    expect(store().session!.client_id).not.toBe(first.client_id)
  })

  it('buildPayload carries client_id and the offset captured at the start', () => {
    const { store } = setup()
    store().startSession('A', done)
    store().restoreSession({ ...store().session!, tz_offset_minutes: -240 })
    const p = store().buildPayload()
    expect(p.client_id).toBe(store().session!.client_id)
    expect(p.tz_offset_minutes).toBe(-240)
  })

  it('buildPayload falls back to the offset of the start instant for a session without one', () => {
    const { store } = setup()
    store().restoreSession({ name: 'Old', started_at: '2026-07-01T10:00:00Z', exercises: done, client_id: 'x' })
    expect(store().buildPayload().tz_offset_minutes).toBe(utcOffsetMinutes('2026-07-01T10:00:00Z'))
  })

  it('hydrate gives a legacy session a client_id and keeps it across boots', async () => {
    const legacy = { name: 'Push A', started_at: '2026-07-01T10:00:00Z', exercises: [] }
    const { store, storage } = setup({ [WORKOUT_SESSION_KEY]: JSON.stringify(legacy) })
    await store().hydrate()
    const id = store().session!.client_id
    expect(id).toMatch(ID)
    await Promise.resolve()
    expect(JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!).client_id).toBe(id)
    const again = createWorkoutSession(storage)
    await again.getState().hydrate()
    expect(again.getState().session!.client_id).toBe(id)
  })

  it('does not mistake text mentioning client_id for an id', async () => {
    const legacy = { name: 'Push A', started_at: '2026-07-01T10:00:00Z', exercises: [{ sets: [], notes: 'the "client_id" thing' }] }
    const { store, storage } = setup({ [WORKOUT_SESSION_KEY]: JSON.stringify(legacy) })
    await store().hydrate()
    await Promise.resolve()
    expect(JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!).client_id).toBe(store().session!.client_id)
  })
})

describe('a session belongs to the account that started it', () => {
  const A: SessionOwner = { user_id: 1, server_url: 'https://a.example' }
  const B: SessionOwner = { user_id: 2, server_url: 'https://a.example' }
  const ex = [{ exercise_id: 1, exercise: { id: 1, name: 'Bench' }, sets: [{ set_number: 1, target_reps: 5, target_weight: 100, actual_reps: 5, actual_weight: 100, completed: true }] }] as any

  function owned(seed: Record<string, string> = {}) {
    const storage = createMemoryStorage(seed)
    let who: SessionOwner | null = A
    const useStore = createWorkoutSession(storage, { owner: () => who })
    return { storage, useStore, store: () => useStore.getState(), as: (o: SessionOwner | null) => { who = o } }
  }
  const parked = (storage: ReturnType<typeof createMemoryStorage>) => JSON.parse(storage.dump()[PARKED_SESSIONS_KEY] ?? '[]')
  const settle = () => new Promise<void>(r => setTimeout(r, 0))

  it('startSession records who is signed in and on which server', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    expect(t.store().session?.owner).toEqual(A)
    expect(JSON.parse(t.storage.dump()[WORKOUT_SESSION_KEY]).owner).toEqual(A)
  })

  it('signing out keeps the session, and the same account finds it again', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    t.as(null)
    await t.store().syncOwner()
    expect(t.store().session?.name).toBe('Push')
    t.as(A)
    await t.store().syncOwner()
    expect(t.store().session?.name).toBe('Push')
    expect(parked(t.storage)).toEqual([])
  })

  it('another account does not see the session, and it is kept for its owner', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    t.as(B)
    await t.store().syncOwner()
    expect(t.store().session).toBeNull()
    expect(t.storage.dump()[WORKOUT_SESSION_KEY]).toBeUndefined()
    expect(parked(t.storage).map((s: any) => [s.name, s.owner])).toEqual([['Push', A]])
  })

  it('the rest does not cross to another account, nor come back to its own', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    t.store().startRest(90, 0, 0)
    t.as(B)
    await t.store().syncOwner()
    expect(t.store().restEndsAt).toBeNull()
    expect(t.storage.dump()[REST_KEY]).toBeUndefined()
    t.as(A)
    await t.store().syncOwner()
    expect(t.store().restEndsAt).toBeNull()
  })

  it('the owner signing back in gets the workout back, sets and start time intact', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    const before = t.store().session!
    t.as(B)
    await t.store().syncOwner()
    t.as(A)
    await t.store().syncOwner()
    expect(t.store().session).toEqual(before)
    expect(JSON.parse(t.storage.dump()[WORKOUT_SESSION_KEY])).toEqual(before)
    expect(t.storage.dump()[PARKED_SESSIONS_KEY]).toBeUndefined()
  })

  it('the same user id on a different server is a different owner', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    t.as({ user_id: 1, server_url: 'https://b.example' })
    await t.store().syncOwner()
    expect(t.store().session).toBeNull()
    expect(parked(t.storage)).toHaveLength(1)
  })

  it('each account keeps its own session across switches', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('A workout', ex)
    t.as(B)
    await t.store().syncOwner()
    t.store().startSession('B workout', ex)
    t.as(A)
    await t.store().syncOwner()
    expect(t.store().session?.name).toBe('A workout')
    t.as(B)
    await t.store().syncOwner()
    expect(t.store().session?.name).toBe('B workout')
    expect(parked(t.storage).map((s: any) => s.name)).toEqual(['A workout'])
  })

  it('a session from an older build is claimed by the account signed in', async () => {
    const t = owned({ [WORKOUT_SESSION_KEY]: JSON.stringify({ name: 'Old', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex }) })
    await t.store().hydrate()
    expect(t.store().session?.owner).toEqual(A)
    expect(JSON.parse(t.storage.dump()[WORKOUT_SESSION_KEY]).owner).toEqual(A)
  })

  it('nothing moves while the signed-in account is not known', async () => {
    const t = owned({ [WORKOUT_SESSION_KEY]: JSON.stringify({ name: 'Old', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex }) })
    t.as(null)
    await t.store().hydrate()
    expect(t.store().session?.owner).toBeUndefined()
    expect(t.store().session?.name).toBe('Old')
  })

  it("the other account's session is gone from memory before any storage call settles", async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    t.store().openGym()
    t.as(B)
    const done = t.store().syncOwner()
    expect(t.store().session).toBeNull()
    expect(t.store().gymOpen).toBe(false)
    await done
  })

  it('a session started while the switch is still writing is not overwritten', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('A workout', ex)
    t.as(B)
    const done = t.store().syncOwner()
    t.store().startSession('B workout', ex)
    await done
    expect(t.store().session?.name).toBe('B workout')
    expect(parked(t.storage).map((s: any) => s.name)).toEqual(['A workout'])
  })

  it('a parked copy of the session in the slot is dropped (crash between writes)', async () => {
    const s = { name: 'Push', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex, owner: A }
    const t = owned({ [WORKOUT_SESSION_KEY]: JSON.stringify(s), [PARKED_SESSIONS_KEY]: JSON.stringify([s]) })
    await t.store().hydrate()
    await settle()
    expect(t.store().session?.name).toBe('Push')
    expect(t.storage.dump()[PARKED_SESSIONS_KEY]).toBeUndefined()
  })

  it('an unreadable parked entry costs only itself', async () => {
    const good = { name: 'Mine', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex, owner: A }
    const t = owned({ [PARKED_SESSIONS_KEY]: JSON.stringify([{ name: 5 }, 'junk', { ...good, owner: 'x' }, good]) })
    await t.store().hydrate()
    expect(t.store().session?.name).toBe('Mine')
    const bad = owned({ [PARKED_SESSIONS_KEY]: '{{{' })
    await bad.store().hydrate()
    expect(bad.store().session).toBeNull()
  })

  it('a malformed owner reads as no owner', async () => {
    const t = owned({ [WORKOUT_SESSION_KEY]: JSON.stringify({ name: 'Old', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex, owner: { user_id: 'one' } }) })
    t.as(null)
    await t.store().hydrate()
    expect(t.store().session?.name).toBe('Old')
    expect(t.store().session?.owner).toBeUndefined()
  })

  it('restoreSession files the session under the account signed in', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().restoreSession({ name: 'Undo', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex })
    expect(t.store().session?.owner).toEqual(A)
  })

  it('restoreSession refuses a snapshot another account made', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().restoreSession({ name: 'Undo', started_at: '2026-01-01T00:00:00.000Z', client_id: 'c1', exercises: ex, owner: B })
    expect(t.store().session).toBeNull()
    expect(t.storage.dump()[WORKOUT_SESSION_KEY]).toBeUndefined()
  })

  it('the finish payload never carries the owner', async () => {
    const t = owned()
    await t.store().hydrate()
    t.store().startSession('Push', ex)
    expect(JSON.stringify(t.store().buildPayload())).not.toContain('owner')
  })

  it('with no owner binding the store behaves as before', async () => {
    const { store, storage } = setup()
    await store().hydrate()
    store().startSession('Push', ex)
    expect(store().session?.owner).toBeUndefined()
    await store().syncOwner()
    expect(store().session?.name).toBe('Push')
    expect(storage.dump()[PARKED_SESSIONS_KEY]).toBeUndefined()
  })
})
