import { createWorkoutSession, REST_KEY, WORKOUT_SESSION_KEY, runningRestOf } from './workoutSession'
import type { ActiveSession, ActiveSessionExercise, ActiveSessionSet } from '../types'
import { createMemoryStorage } from '../testing/memoryStorage'
import { createNativeActivityModel } from '../testing/nativeActivityModel'
import { createActivitySync } from '../utils/activitySync'
import { projectSnapshot, snapshotFormat, unitToShow, type ActivitySnapshot } from '../utils/activitySnapshot'
import { remoteActionId, restAfterSet, type RemoteAction } from '../utils/remoteActions'

const aSet = (over: Partial<ActiveSessionSet> = {}): ActiveSessionSet => ({
  set_number: 1, target_reps: 8, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: false, ...over,
})
const anExercise = (id: number, sets = 3, over: Partial<ActiveSessionExercise> = {}): ActiveSessionExercise => ({
  exercise_id: id, exercise: { id, name: `Lift ${id}` } as ActiveSessionExercise['exercise'], notes: '',
  sets: Array.from({ length: sets }, (_, i) => aSet({ set_number: i + 1 })), ...over,
})
const prefs = { rest_enabled: true, rest_seconds_default: 90 }
const t = ((key: string, o?: Record<string, unknown>) => `${key}${o ? ` ${JSON.stringify(o)}` : ''}`) as unknown as Parameters<typeof snapshotFormat>[0]['t']
const format = snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs })
const restAfter = (session: ActiveSession, uid: string) => {
  for (let i = 0; i < session.exercises.length; i++) {
    const j = session.exercises[i].sets.findIndex((s) => s.uid === uid)
    if (j >= 0) return restAfterSet(session.exercises, i, j, prefs)
  }
  return 0
}

function setup(seed: Record<string, string> = {}) {
  const storage = createMemoryStorage(seed)
  const useStore = createWorkoutSession(storage)
  return { storage, useStore, store: () => useStore.getState() }
}
const uids = (session: ActiveSession | null) => (session?.exercises ?? []).flatMap((e) => e.sets.map((s) => s.uid))
const settled = () => new Promise((r) => setTimeout(r, 0))

describe('every set of a running workout has a lasting id', () => {
  it('from the moment the workout starts, and through every way a set comes in', () => {
    const { store } = setup()
    store().startSession('Push', [anExercise(1), anExercise(2, 2)])
    const first = uids(store().session)
    expect(first).toHaveLength(5)
    expect(first.every((u) => typeof u === 'string' && u!.length > 0)).toBe(true)
    expect(new Set(first).size).toBe(5)

    store().addSet(0)
    store().addExercise(anExercise(3, 1))
    store().swapExercise(1, { id: 9, name: 'Other' } as ActiveSessionExercise['exercise'])
    const all = uids(store().session)
    expect(all.every((u) => typeof u === 'string' && u!.length > 0)).toBe(true)
    expect(new Set(all).size).toBe(all.length)
    // The sets that were there keep theirs.
    expect(all.slice(0, 3)).toEqual(first.slice(0, 3))
  })

  it('keeps the id when the set is ticked, un-ticked, moved or renumbered', () => {
    const { store } = setup()
    store().startSession('Push', [anExercise(1), anExercise(2)])
    const [a1, a2, a3, b1] = uids(store().session)
    store().completeSet(0, 1)
    store().completeSet(0, 1)
    store().removeSet(0, 0)
    store().moveExercise(0, 1)
    expect(uids(store().session)).toEqual([b1, expect.any(String), expect.any(String), a2, a3])
    store().undoLast()
    expect(uids(store().session).slice(3)).toEqual([a1, a2, a3])
  })

  it('a session saved before ids existed gets them when read, and keeps them across starts', async () => {
    const old = { name: 'Old', started_at: '2026-07-01T10:00:00Z', client_id: 'c-1', exercises: [anExercise(1, 2)] }
    const first = setup({ [WORKOUT_SESSION_KEY]: JSON.stringify(old) })
    await first.store().hydrate()
    const given = uids(first.store().session)
    expect(given.every((u) => typeof u === 'string' && u!.length > 0)).toBe(true)
    expect(first.store().session!.exercises[0].sets[0]).toMatchObject({ target_reps: 8, completed: false })
    await settled()
    const again = createWorkoutSession(first.storage)
    await again.getState().hydrate()
    expect(uids(again.getState().session)).toEqual(given)
  })

  it('two sets that came out of storage with one id are told apart', async () => {
    const twin = { name: 'T', started_at: '2026-07-01T10:00:00Z', client_id: 'c-1', exercises: [{ ...anExercise(1, 2), sets: [aSet({ uid: 'x' }), aSet({ uid: 'x' })] }] }
    const { store } = setup({ [WORKOUT_SESSION_KEY]: JSON.stringify(twin) })
    await store().hydrate()
    const [one, two] = uids(store().session)
    expect(one).toBe('x')
    expect(two).not.toBe('x')
  })

  it('the id is not part of what is sent when the workout is finished', () => {
    const { store } = setup()
    store().startSession('Push', [anExercise(1, 1)])
    store().completeSet(0, 0)
    expect(JSON.stringify(store().buildPayload())).not.toContain('uid')
  })
})

describe('the rest timer survives a restart of the app', () => {
  const relaunch = async (storage: ReturnType<typeof createMemoryStorage>) => {
    const next = createWorkoutSession(storage)
    await next.getState().hydrate()
    return next.getState()
  }

  it('is kept as the instant it ends and the set it follows, and comes back still counting', async () => {
    const { store, storage } = setup()
    store().startSession('Push', [anExercise(1), anExercise(2)])
    store().completeSet(1, 0)
    store().startRest(90, 1, 0)
    const { restEndsAt, restId } = store()
    await settled()
    const kept = JSON.parse((await storage.get(REST_KEY))!)
    expect(kept).toEqual({ rest_id: restId, ends_at: restEndsAt, duration_sec: 90, after_set_uid: store().session!.exercises[1].sets[0].uid })

    const back = await relaunch(storage)
    expect(back).toMatchObject({ restId, restEndsAt, restDurationSec: 90, restExIdx: 1, restSetIdx: 0, restPausedRemainingMs: null })
  })

  it('a rest that ended while the app was away comes back over under its own name, and not yet seen', async () => {
    const { store, storage } = setup()
    store().startSession('Push', [anExercise(1)])
    store().completeSet(0, 0)
    await settled()
    const uid = store().session!.exercises[0].sets[0].uid
    await storage.set(REST_KEY, JSON.stringify({ rest_id: 'r', ends_at: Date.now() - 1000, duration_sec: 90, after_set_uid: uid }))
    const ended = JSON.parse((await storage.get(REST_KEY))!).ends_at
    const back = await relaunch(storage)
    expect(back).toMatchObject({ restId: 'r', restEndsAt: ended, restUnseen: true })
    await settled()
    expect(JSON.parse((await storage.get(REST_KEY))!)).toMatchObject({ rest_id: 'r', ends_at: ended })
  })

  it('a paused rest comes back paused; adjusting, pausing and clearing are all kept', async () => {
    const { store, storage } = setup()
    store().startSession('Push', [anExercise(1)])
    store().completeSet(0, 0)
    store().startRest(60, 0, 0)
    store().adjustRest(30)
    store().pauseRest()
    await settled()
    const back = await relaunch(storage)
    expect(back.restEndsAt).toBeNull()
    expect(back.restPausedRemainingMs!).toBeGreaterThan(89_000)
    expect(back.restDurationSec).toBe(90)
    store().clearRest()
    await settled()
    expect(await storage.get(REST_KEY)).toBeNull()
    expect((await relaunch(storage)).restId).toBeNull()
  })

  it('follows its set when exercises move, and goes with it when the set is removed or the workout ends', async () => {
    const { store, storage } = setup()
    store().startSession('Push', [anExercise(1), anExercise(2)])
    store().completeSet(0, 1)
    store().startRest(90, 0, 1)
    store().moveExercise(0, 1)
    await settled()
    expect(await relaunch(storage)).toMatchObject({ restExIdx: 1, restSetIdx: 1 })
    store().cancelSession()
    await settled()
    expect(await storage.get(REST_KEY)).toBeNull()
  })

  it.each([
    ['not json', '{{{'],
    ['the wrong shape', '[1,2]'],
    ['without an end', JSON.stringify({ rest_id: 'r', duration_sec: 60, after_set_uid: 'u' })],
    ['for a set that is gone', JSON.stringify({ rest_id: 'r', ends_at: Date.now() + 60_000, duration_sec: 60, after_set_uid: 'nowhere' })],
  ])('a kept rest that is %s reads as no rest', async (_label, raw) => {
    const { store } = setup({
      [WORKOUT_SESSION_KEY]: JSON.stringify({ name: 'T', started_at: '2026-07-01T10:00:00Z', client_id: 'c', exercises: [anExercise(1)] }),
      [REST_KEY]: raw,
    })
    await store().hydrate()
    expect(store().restId).toBeNull()
    expect(store().restEndsAt).toBeNull()
  })

  it('no rest comes back onto a set whose stopwatch is running', async () => {
    const session = { name: 'T', started_at: '2026-07-01T10:00:00Z', client_id: 'c', exercises: [{ ...anExercise(1), sets: [aSet({ uid: 'u1', completed: true }), aSet({ uid: 'u2', timer_started_at: Date.now() })] }] }
    const { store } = setup({
      [WORKOUT_SESSION_KEY]: JSON.stringify(session),
      [REST_KEY]: JSON.stringify({ rest_id: 'r', ends_at: Date.now() + 60_000, duration_sec: 60, after_set_uid: 'u1' }),
    })
    await store().hydrate()
    expect(store().restId).toBeNull()
  })
})

describe('absorbRemote: what was pressed outside the app', () => {
  const press = (sessionId: string, seq: number, uid: string, at = Date.now()): RemoteAction =>
    ({ id: remoteActionId(sessionId, seq, 'set_done'), seq, kind: 'set_done', session_id: sessionId, set_uid: uid, base_rev: 1, at })

  it('ticks the set, starts its rest, and resolves only once both are in storage', async () => {
    const storage = createMemoryStorage()
    const order: string[] = []
    let release: (() => void) | null = null
    const slow = {
      ...storage,
      set: async (key: string, value: string) => {
        if (key === WORKOUT_SESSION_KEY && value.includes('applied_actions')) await new Promise<void>((r) => { release = r })
        await storage.set(key, value)
        order.push(`written ${key}`)
      },
    }
    const useStore = createWorkoutSession(slow)
    useStore.getState().startSession('Push', [anExercise(1)])
    const session = useStore.getState().session!
    const uid = session.exercises[0].sets[0].uid!
    const done = useStore.getState().absorbRemote([press(session.client_id!, 4, uid, Date.now())], { restAfter }).then((r) => {
      order.push('acknowledged')
      return r
    })
    await settled()
    // The app already shows it, but the caller has not been told: the write is still out.
    expect(useStore.getState().session!.exercises[0].sets[0].completed).toBe(true)
    expect(order).not.toContain('acknowledged')
    release!()
    const result = await done
    expect(result).toEqual({ outcomes: [{ id: `${session.client_id}:4:set_done`, outcome: 'applied' }], ackedSeq: 4 })
    expect(order.indexOf('acknowledged')).toBeGreaterThan(order.lastIndexOf(`written ${WORKOUT_SESSION_KEY}`))
    expect(order.indexOf('acknowledged')).toBeGreaterThan(order.indexOf(`written ${REST_KEY}`))
    expect(JSON.parse((await storage.get(WORKOUT_SESSION_KEY))!).applied_actions).toEqual([`${session.client_id}:4:set_done`])
    expect(useStore.getState()).toMatchObject({ restDurationSec: 90, restExIdx: 0, restSetIdx: 0, restId: `${session.client_id}:4:set_done:rest` })
  })

  it('the same press after a restart is counted once; one for another workout changes nothing', async () => {
    const { store, storage } = setup()
    store().startSession('Push', [anExercise(1)])
    const session = store().session!
    const action = press(session.client_id!, 2, session.exercises[0].sets[1].uid!)
    await store().absorbRemote([action], { restAfter })
    const next = createWorkoutSession(storage)
    await next.getState().hydrate()
    const again = await next.getState().absorbRemote([action, press('someone-else', 3, 'x')], { restAfter })
    expect(again.outcomes.map((o) => o.outcome)).toEqual(['duplicate', 'other_session'])
    expect(again.ackedSeq).toBe(3)
    expect(next.getState().session!.logged).toHaveLength(1)
    expect(next.getState().session!.exercises[0].sets.map((s) => s.completed)).toEqual([false, true, false])
  })

  it('undo in the app takes a tick from outside back like any other', async () => {
    const { store } = setup()
    store().startSession('Push', [anExercise(1)])
    const session = store().session!
    await store().absorbRemote([press(session.client_id!, 1, session.exercises[0].sets[0].uid!)], { restAfter })
    expect(store().undoLast()).toEqual({ exIdx: 0, setIdx: 0 })
    expect(store().session!.exercises[0].sets[0].completed).toBe(false)
    expect(store().restId).toBeNull()
  })
})

describe('a press is only acknowledged once it is saved', () => {
  const failing = () => {
    const inner = createMemoryStorage()
    const world = { fails: null as string | null }
    const storage = { ...inner, set: async (key: string, value: string) => {
      if (key === world.fails) throw new Error('disk full')
      await inner.set(key, value)
    } }
    const useStore = createWorkoutSession(storage)
    const native = createNativeActivityModel()
    const sync = createActivitySync({ store: useStore, native, format: () => format })
    return { inner, world, useStore, native, sync, store: () => useStore.getState() }
  }

  it.each([WORKOUT_SESSION_KEY, REST_KEY])('stays in the log while %s cannot be written, and is counted once', async (key) => {
    const { inner, world, useStore, native, sync, store } = failing()
    await store().hydrate()
    store().startSession('Push', [anExercise(1)])
    await sync.sync()
    world.fails = key
    native.press('set_done', store().session!.client_id!, native.snapshot!.seq, Date.now())
    await sync.sync()
    expect(native.log).toHaveLength(1)
    await sync.sync()
    expect(native.log).toHaveLength(1)

    world.fails = null
    await sync.sync()
    expect(native.log).toHaveLength(0)
    expect(JSON.parse((await inner.get(WORKOUT_SESSION_KEY))!).logged).toHaveLength(1)
    expect(JSON.parse((await inner.get(REST_KEY))!).duration_sec).toBe(90)
    expect(useStore.getState().session!.logged).toHaveLength(1)
    sync.stop()
  })

  it('a press after the workout was let go does not write it back', async () => {
    const { store, storage } = setup()
    store().startSession('Push', [anExercise(1)])
    const session = store().session!
    store().letGo()
    const answer = await store().absorbRemote([{ id: remoteActionId(session.client_id!, 1, 'set_done'), seq: 1, kind: 'set_done', session_id: session.client_id!, set_uid: session.exercises[0].sets[0].uid!, base_rev: 1, at: Date.now() }], { restAfter })
    await settled()
    expect(await storage.get(WORKOUT_SESSION_KEY)).toBeNull()
    expect(await storage.get(REST_KEY)).toBeNull()
    expect(answer.ackedSeq).toBe(1)
  })
})

function rng(seed: number) {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let x = Math.imul(s ^ (s >>> 15), 1 | s)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T,>(xs: T[]): T => xs[Math.floor(next() * xs.length)] }
}

// The whole path with the real store, the real glue and the model of native: presses in the app and
// outside it in any order, the log read twice or out of order, the app killed at any point.
describe('property: taps in the app and outside it, in any order', () => {
  it('every set is counted at most once, none is lost, and native shows what the app shows', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed)
      const storage = createMemoryStorage()
      const native = createNativeActivityModel()
      let useStore = createWorkoutSession(storage)
      let glue = createActivitySync({ store: useStore, native, format: () => format })
      await useStore.getState().hydrate()
      const rows = [anExercise(1, 3, { rest_seconds: 120 }), anExercise(2, 2, r.int(2) ? { superset_group: 1 } : {}), anExercise(3, 3, r.int(2) ? { superset_group: 1 } : {}), anExercise(4, 2)]
      useStore.getState().startSession('Push', rows)
      await glue.sync()
      const sid = useStore.getState().session!.client_id!
      // What must be true at the end, kept apart from the code under test: which sets are done.
      const expected = new Map<string, boolean>(uids(useStore.getState().session).map((u) => [u!, false]))
      const counted = new Set<string>()
      // The ticks that stand, oldest first, as the model knows them.
      let ticks: { uid: string; id: string }[] = []
      const pressed: RemoteAction[] = []
      const store = () => useStore.getState()
      const sets = () => store().session!.exercises.flatMap((e, i) => e.sets.map((s, j) => ({ s, i, j })))
      // The model takes a press the way the reducer must: once per id, only on an open set that exists.
      const expectPress = (a: RemoteAction) => {
        if (counted.has(a.id)) return
        counted.add(a.id)
        if (a.kind === 'set_done' && expected.get(a.set_uid) === false) {
          expected.set(a.set_uid, true)
          ticks.push({ uid: a.set_uid, id: a.id })
        } else if (a.kind === 'undo') {
          // Only the latest tick can be taken back.
          const latest = ticks[ticks.length - 1]
          if (latest && latest.id === a.log_id) { expected.set(latest.uid, false); ticks.pop() }
        }
      }
      let now = Date.now()

      for (let step = 0; step < 30; step++) {
        now += 500
        const what = r.int(12)
        if (what < 4 && native.snapshot) {
          const before = native.log.length
          native.press(r.pick(['set_done', 'set_done', 'set_done', 'set_done', 'rest_add', 'rest_skip', 'undo'] as const), sid, native.snapshot.seq, now)
          pressed.push(...native.log.slice(before))
        } else if (what < 6) {
          const { s, i, j } = r.pick(sets())
          // The app takes the log in when it comes to the front, before anyone can touch a set.
          await glue.sync()
          pressed.forEach(expectPress)
          const fresh = store().session!.exercises[i]?.sets[j]
          if (fresh?.uid === s.uid) {
            store().completeSet(i, j)
            expected.set(s.uid!, !fresh.completed)
            const now = store().session!.exercises[i].sets[j]
            ticks = ticks.filter((x) => x.uid !== s.uid)
            if (now.completed) ticks.push({ uid: s.uid!, id: now.log_id! })
            if (!fresh.completed) {
              store().clearRest()
              const seconds = restAfterSet(store().session!.exercises, i, j, prefs)
              if (seconds > 0) store().startRest(seconds, i, j)
            }
          }
        } else if (what === 6) {
          await glue.sync()
          const at = r.int(store().session!.exercises.length)
          store().addSet(at)
          const added = store().session!.exercises[at].sets.slice(-1)[0]
          expected.set(added.uid!, false)
        } else if (what === 7) {
          await glue.sync()
          pressed.forEach(expectPress)
          const open = sets().filter((x) => !x.s.completed && store().session!.exercises[x.i].sets.length > 1)
          if (open.length) {
            const { s, i, j } = r.pick(open)
            store().removeSet(i, j)
            // A removal is the latest thing done now: no tick before it can be taken back from outside.
            ticks.push({ uid: '', id: 'a removal' })
            expected.delete(s.uid!)
          }
        } else if (what === 8) {
          await glue.sync()
          const n = store().session!.exercises.length
          store().moveExercise(r.int(n), r.int(n))
        } else if (what === 9) {
          // The log is read again, whole, in any order: JavaScript had already taken some of it in.
          const read = [...pressed, ...native.log].sort(() => r.next() - 0.5)
          await store().absorbRemote(read, { restAfter })
          // The model takes them in the order they were pressed, as the reducer does.
          pressed.filter((x) => read.includes(x)).forEach(expectPress)
        } else if (what === 10) {
          // The app is killed and started again; sometimes before it could tell native anything.
          glue.stop()
          await settled()
          useStore = createWorkoutSession(storage)
          glue = createActivitySync({ store: useStore, native, format: () => format })
          await useStore.getState().hydrate()
          if (r.int(3)) await glue.sync()
        } else {
          await glue.sync()
        }
        pressed.forEach((a) => { if (!native.log.includes(a)) expectPress(a) })
        const all = sets().map((x) => x.s)
        // Every set has an id of its own, and a done set one tick: never two.
        expect({ seed, step, n: new Set(all.map((s) => s.uid)).size }).toEqual({ seed, step, n: all.length })
        const logIds = all.filter((s) => s.completed).map((s) => s.log_id)
        expect({ seed, step, n: new Set(logIds).size }).toEqual({ seed, step, n: logIds.length })
        const logged = store().session!.logged ?? []
        expect({ seed, step, twice: logged.length - new Set(logged).size }).toEqual({ seed, step, twice: 0 })
        for (const id of logIds) expect(logged).toContain(id)
      }

      await glue.sync()
      await glue.sync()
      pressed.forEach(expectPress)
      const end = store().session!
      // None lost, none twice: the sets that are done are exactly the ones that were pressed done.
      const got = new Map(end.exercises.flatMap((e) => e.sets.map((s) => [s.uid!, s.completed] as const)))
      expect({ seed, done: [...got].sort() }).toEqual({ seed, done: [...expected].sort() })
      // Native shows what the app shows, and has nothing left to say.
      expect(native.log).toEqual([])
      const drawn = projectSnapshot({ session: end, rest: runningRestOf(store()) }, 0, format)!
      expect({ seed, current: native.snapshot!.current, upcoming: native.snapshot!.upcoming, rest: native.snapshot!.rest })
        .toEqual({ seed, current: drawn.current, upcoming: drawn.upcoming, rest: drawn.rest })
      // And a restart changes none of it.
      glue.stop()
      await settled()
      const after = createWorkoutSession(storage)
      await after.getState().hydrate()
      expect(after.getState().session).toEqual(end)
      const keptRest = runningRestOf(after.getState())
      const liveRest = runningRestOf(store())
      // One that ran out comes back over; none comes back with more left than its length.
      const most = Date.now() + (liveRest?.duration_sec ?? 0) * 1000
      if (liveRest?.ends_at != null && liveRest.ends_at > most - 1000) {
        expect({ ...keptRest, ends_at: 0 }).toEqual({ ...liveRest, ends_at: 0 })
        expect(Math.abs(keptRest!.ends_at! - most)).toBeLessThan(1000)
      } else expect(keptRest).toEqual(liveRest)
    }
  })
})

// A press on the lock screen can start the app's process with nobody looking: the session is read
// from the phone at once, the settings later or, with no network, not at all.
describe('the unit of the card through a start that does not know it', () => {
  const formatFor = (known: boolean, own: string) => (kept: string) =>
    snapshotFormat({ t, unit: unitToShow(known, own, kept), unitKnown: known, prefs })
  const weighted = () => {
    const ex = anExercise(1, 3)
    return { ...ex, sets: ex.sets.map((s) => ({ ...s, target_weight: 220.5, target_reps: 5 })) }
  }

  it('redraws in the unit the card had, and in the account\'s own once that is read', async () => {
    const storage = createMemoryStorage()
    const native = createNativeActivityModel()
    let useStore = createWorkoutSession(storage)
    let glue = createActivitySync({ store: useStore, native, format: formatFor(true, 'kg') })
    await useStore.getState().hydrate()
    useStore.getState().startSession('Push', [weighted()])
    await glue.sync()
    const before = native.snapshot!
    expect(before.weight_unit).toBe('kg')
    expect(before.current?.face?.unit).toBe('kg')
    glue.stop()

    // The process is gone; a press starts a new one, whose settings store stands on its default.
    useStore = createWorkoutSession(storage)
    glue = createActivitySync({ store: useStore, native, format: formatFor(false, 'lbs') })
    await useStore.getState().hydrate()
    await glue.sync()
    const headless = native.snapshot!
    expect(headless.weight_unit).toBe('kg')
    expect(headless.current?.face).toEqual(before.current?.face)
    glue.stop()

    // The settings arrive and say pounds: the account's own unit wins.
    glue = createActivitySync({ store: useStore, native, format: formatFor(true, 'lbs') })
    await glue.sync()
    expect(native.snapshot!.weight_unit).toBe('lbs')
    expect(native.snapshot!.current?.face?.unit).toBe('lbs')
    glue.stop()
  })

  it('with no card and no unit known, writes none', async () => {
    const native = createNativeActivityModel()
    const useStore = createWorkoutSession(createMemoryStorage())
    const glue = createActivitySync({ store: useStore, native, format: formatFor(false, 'lbs') })
    await useStore.getState().hydrate()
    useStore.getState().startSession('Push', [weighted()])
    await glue.sync()
    expect(native.snapshot!.weight_unit).toBeUndefined()
    expect(native.snapshot!.current?.face?.unit).not.toBe('lbs')
    glue.stop()
  })
})

// What the phone does at the end of a rest is the person's choice, kept on the phone. Native needs
// it with JavaScript asleep, so it rides in the snapshot.
describe('the app starts and tells the picture already held', () => {
  it('keeps the card\'s number, so the press that woke the app still counts', () => {
    const first = createNativeActivityModel()
    const told = { schema: 1, session_id: 's1', rev: 4, finished: false, started_at: 1000, name: 'Push', current: { set_uid: 'u1', can_log: true }, upcoming: [], open_beyond: 0, rest_step_sec: 15, labels: {} } as never as ActivitySnapshot
    first.publishNow(told, 0)
    const shown = first.snapshot!
    // A new process: what is on disk, and JavaScript counting its pictures from one again.
    const native = createNativeActivityModel(shown)
    native.publishNow({ ...told, rev: 1 }, 0)
    expect(native.snapshot!.seq).toBe(shown.seq)
    expect(native.press('set_done', 's1', shown.seq, 2000)).toBe(true)

    const before = native.snapshot!.seq
    native.publishNow({ ...told, name: 'Pull', rev: 2 }, native.log[0].seq)
    expect(native.snapshot!.seq).toBeGreaterThan(before)
  })
})

describe('the app starts after the rest has run out', () => {
  const told = { schema: 1, session_id: 's1', rev: 4, finished: false, started_at: 1000, name: 'Push', current: { set_uid: 'u1', can_log: true }, upcoming: [], open_beyond: 0, last_done: null, rest_step_sec: 15, labels: {} } as never as ActivitySnapshot
  const resting = { ...told, rest: { rest_id: 'r1', ends_at: 61_000, duration_sec: 60, after_set_uid: 'u0' } } as ActivitySnapshot

  it('keeps the card\'s number and its rest, so the late +15 s that woke the app counts', () => {
    const first = createNativeActivityModel()
    first.publishNow(resting, 0, 1000)
    const shown = first.snapshot!
    const native = createNativeActivityModel(shown)
    native.publishNow({ ...told, rev: 1, rest: null, stale_at: 990_000 }, 0, 80_000)
    expect(native.snapshot!.seq).toBe(shown.seq)
    expect(native.snapshot!.rest?.rest_id).toBe('r1')
    expect(native.press('rest_add', 's1', shown.seq, 80_100)).toBe(true)
  })

  it('is a new picture while the rest still runs, or with something else changed', () => {
    const first = createNativeActivityModel()
    first.publishNow(resting, 0, 1000)
    const shown = first.snapshot!
    const early = createNativeActivityModel(shown)
    early.publishNow({ ...told, rev: 1, rest: null }, 0, 30_000)
    expect(early.snapshot!.seq).toBeGreaterThan(shown.seq)
    const other = createNativeActivityModel(shown)
    other.publishNow({ ...told, rev: 1, rest: null, name: 'Pull' }, 0, 80_000)
    expect(other.snapshot!.seq).toBeGreaterThan(shown.seq)
  })

  it('is a new picture when the app is alive and ends the rest itself, and for a paused rest', () => {
    const alive = createNativeActivityModel()
    alive.publishNow(resting, 0, 1000)
    const shown = alive.snapshot!
    alive.publishNow({ ...told, rest: null }, 0, 80_000)
    expect(alive.snapshot!.seq).toBeGreaterThan(shown.seq)
    expect(alive.snapshot!.rest).toBeNull()

    const first = createNativeActivityModel()
    first.publishNow({ ...told, rest: { rest_id: 'r1', ends_at: null, duration_sec: 60, after_set_uid: 'u0', paused_remaining_ms: 20_000 } } as ActivitySnapshot, 0, 1000)
    const paused = first.snapshot!
    const native = createNativeActivityModel(paused)
    native.publishNow({ ...told, rev: 1, rest: null }, 0, 80_000)
    expect(native.snapshot!.seq).toBeGreaterThan(paused.seq)
  })
})

// Simulator run 52175861682: the app was put to sleep between "+15 s" and its own answer to it,
// told that answer when "Skip" woke it, and "Skip" did nothing.
describe('the app answers a press only when the next one wakes it', () => {
  it('keeps the card\'s number, so "Skip" after "+15 s" counts', async () => {
    const storage = createMemoryStorage()
    const native = createNativeActivityModel()
    const useStore = createWorkoutSession(storage)
    const glue = createActivitySync({ store: useStore, native, format: () => format })
    await useStore.getState().hydrate()
    useStore.getState().startSession('Push', [anExercise(1, 3, { rest_seconds: 120 })])
    await glue.sync()
    const sid = useStore.getState().session!.client_id!
    const now = Date.now()
    expect(native.press('set_done', sid, native.snapshot!.seq, now)).toBe(true)
    await glue.sync()
    expect(native.press('rest_add', sid, native.snapshot!.seq, now + 1000)).toBe(true)
    const card = native.snapshot!
    await glue.sync()
    expect(native.log).toEqual([])
    expect(native.snapshot!.seq).toBe(card.seq)
    expect(native.press('rest_skip', sid, card.seq, now + 20_000)).toBe(true)
    glue.stop()
  })
})

describe('the choice for the end of a rest in the snapshot', () => {
  const formatWith = (restAlert?: string) => () => snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs, restAlert })

  it('is written when the app knows it, and a start that has not read it keeps the one native holds', async () => {
    const storage = createMemoryStorage()
    const native = createNativeActivityModel()
    let useStore = createWorkoutSession(storage)
    let glue = createActivitySync({ store: useStore, native, format: formatWith('off') })
    await useStore.getState().hydrate()
    useStore.getState().startSession('Push', [anExercise(1, 3)])
    await glue.sync()
    expect(native.snapshot!.rest_alert).toBe('off')
    glue.stop()

    useStore = createWorkoutSession(storage)
    glue = createActivitySync({ store: useStore, native, format: formatWith(undefined) })
    await useStore.getState().hydrate()
    await glue.sync()
    expect(native.snapshot!.rest_alert).toBe('off')
    glue.stop()

    // The choice is read, and it has changed: the card is drawn again for that alone.
    glue = createActivitySync({ store: useStore, native, format: formatWith('sound') })
    const before = native.snapshot!.seq
    await glue.sync()
    expect(native.snapshot!.rest_alert).toBe('sound')
    expect(native.snapshot!.seq).toBeGreaterThan(before)
    glue.stop()
  })

  it('is not carried into another workout', async () => {
    const native = createNativeActivityModel()
    const useStore = createWorkoutSession(createMemoryStorage())
    let glue = createActivitySync({ store: useStore, native, format: formatWith('off') })
    await useStore.getState().hydrate()
    useStore.getState().startSession('Push', [anExercise(1, 3)])
    await glue.sync()
    glue.stop()
    useStore.getState().cancelSession()
    useStore.getState().startSession('Pull', [anExercise(2, 3)])
    glue = createActivitySync({ store: useStore, native, format: formatWith(undefined) })
    await glue.sync()
    expect(native.snapshot!.rest_alert).toBeUndefined()
    glue.stop()
  })
})
