import type { ActiveSession, ActiveSessionExercise, ActiveSessionSet } from '../types'
import { moveItem } from './reorder'
import { canLogBlind, patchSnapshot, projectSnapshot, snapshotFormat, type NativeSnapshot, type SnapshotFormat } from './activitySnapshot'
import {
  applyRemoteActions, remoteActionId, restAfterSet, restIdAfter, tickSet,
  type RemoteAction, type RemoteState, type RunningRest,
} from './remoteActions'
import fixtures from './remoteActions.fixtures.json'
import { createNativeActivityModel } from '../testing/nativeActivityModel'

const SID = 'session-1'
const T0 = 1_800_000_000_000

const aSet = (uid: string, over: Partial<ActiveSessionSet> = {}): ActiveSessionSet => ({
  uid, set_number: 1, target_reps: 8, target_weight: 100, actual_reps: 0, actual_weight: 0, completed: false, ...over,
})
const anExercise = (id: number, sets: ActiveSessionSet[], over: Partial<ActiveSessionExercise> = {}): ActiveSessionExercise => ({
  exercise_id: id, exercise: { id, name: `Lift ${id}` } as ActiveSessionExercise['exercise'], notes: '',
  sets: sets.map((s, i) => ({ ...s, set_number: i + 1 })), ...over,
})
const aSession = (exercises: ActiveSessionExercise[], over: Partial<ActiveSession> = {}): ActiveSession => ({
  name: 'Push', started_at: new Date(T0).toISOString(), client_id: SID, exercises, ...over,
})
// Two exercises of three sets: a1 a2 a3, b1 b2 b3.
const plain = () => aSession([
  anExercise(1, [aSet('a1'), aSet('a2'), aSet('a3')], { rest_seconds: 120 }),
  anExercise(2, [aSet('b1'), aSet('b2'), aSet('b3')]),
])

const prefs = { rest_enabled: true, rest_seconds_default: 90 }
const deps = {
  restAfter: (session: ActiveSession, uid: string) => {
    for (let i = 0; i < session.exercises.length; i++) {
      const j = session.exercises[i].sets.findIndex((s) => s.uid === uid)
      if (j >= 0) return restAfterSet(session.exercises, i, j, prefs)
    }
    return 0
  },
}

let seq = 0
beforeEach(() => { seq = 0 })
const setDone = (uid: string, at = T0 + 1000, session = SID): RemoteAction => {
  seq += 1
  return { id: remoteActionId(session, seq, 'set_done'), seq, kind: 'set_done', session_id: session, set_uid: uid, base_rev: 1, at }
}
const restAdd = (restId: string, at = T0 + 2000, delta = 30): RemoteAction => {
  seq += 1
  return { id: remoteActionId(SID, seq, 'rest_add'), seq, kind: 'rest_add', session_id: SID, rest_id: restId, delta_sec: delta, base_rev: 1, at }
}
const restSkip = (restId: string, at = T0 + 2000): RemoteAction => {
  seq += 1
  return { id: remoteActionId(SID, seq, 'rest_skip'), seq, kind: 'rest_skip', session_id: SID, rest_id: restId, base_rev: 1, at }
}
const start = (session: ActiveSession | null = plain(), rest: RunningRest | null = null): RemoteState => ({ session, rest })
const run = (state: RemoteState, actions: RemoteAction[]) => applyRemoteActions(state, actions, deps)
const setOf = (state: RemoteState, uid: string) => state.session!.exercises.flatMap((e) => e.sets).find((s) => s.uid === uid)!
const ticked = (state: RemoteState) => state.session!.exercises.flatMap((e) => e.sets).filter((s) => s.completed).map((s) => s.uid)

const t = ((key: string, o?: Record<string, unknown>) => `${key}${o ? ` ${JSON.stringify(o)}` : ''}`) as unknown as Parameters<typeof snapshotFormat>[0]['t']
const format: SnapshotFormat = snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs })

describe('applyRemoteActions: a press outside the app counts once', () => {
  it('1. set_done on an open set ticks it, with done_at = at, a log_id, and the id in applied_actions', () => {
    const action = setDone('a1', T0 + 5000)
    const { state, outcomes, ackedSeq } = run(start(), [action])
    const set = setOf(state, 'a1')
    expect(set.completed).toBe(true)
    expect(set.done_at).toBe(T0 + 5000)
    expect(typeof set.log_id).toBe('string')
    expect(state.session!.logged).toEqual([set.log_id])
    expect(state.session!.applied_actions).toEqual([action.id])
    expect(outcomes).toEqual([{ id: action.id, outcome: 'applied' }])
    expect(ackedSeq).toBe(action.seq)
  })

  it('2. the same action twice in one batch, and again in a later batch: one tick, second outcome duplicate', () => {
    const action = setDone('a1')
    const first = run(start(), [action, action])
    expect(first.outcomes.map((o) => o.outcome)).toEqual(['applied', 'duplicate'])
    expect(ticked(first.state)).toEqual(['a1'])
    expect(first.state.session!.logged).toHaveLength(1)
    const later = run(first.state, [action])
    expect(later.outcomes.map((o) => o.outcome)).toEqual(['duplicate'])
    expect(later.state).toEqual(first.state)
    expect(later.ackedSeq).toBe(action.seq)
  })

  it('3. replay of a whole log after a simulated lost acknowledgement: state deep-equals the state after the first run', () => {
    const log = [setDone('a1', T0 + 1000), setDone('a2', T0 + 200_000)]
    log.push(restAdd(restIdAfter(log[1].id), T0 + 201_000), setDone('a3', T0 + 400_000))
    const first = run(start(), log)
    const again = run(first.state, log)
    expect(again.state).toEqual(first.state)
    expect(again.outcomes.every((o) => o.outcome === 'duplicate')).toBe(true)
    expect(again.ackedSeq).toBe(first.ackedSeq)
  })

  it('4. set_done for a set already ticked in the app: target_done, state unchanged except applied_actions', () => {
    const session = plain()
    session.exercises[0].sets[0] = { ...session.exercises[0].sets[0], completed: true, log_id: 'local', done_at: T0 }
    session.logged = ['local']
    const action = setDone('a1')
    const { state, outcomes } = run(start(session), [action])
    expect(outcomes[0].outcome).toBe('target_done')
    expect(state.session).toEqual({ ...session, applied_actions: [action.id], remote_seq: action.seq })
    expect(state.rest).toBeNull()
  })

  it('5. set_done for a set removed in the app: target_gone; for a set that moved (exercise reordered, set inserted before it, exercise swapped): the right set is ticked, found by uid', () => {
    const removed = plain()
    removed.exercises[0].sets = removed.exercises[0].sets.filter((s) => s.uid !== 'a2')
    const gone = run(start(removed), [setDone('a2')])
    expect(gone.outcomes[0].outcome).toBe('target_gone')
    expect(ticked(gone.state)).toEqual([])
    expect(gone.state.session!.applied_actions).toHaveLength(1)

    const reordered = plain()
    reordered.exercises = moveItem(reordered.exercises, 0, 1)
    expect(ticked(run(start(reordered), [setDone('a2')]).state)).toEqual(['a2'])

    const inserted = plain()
    inserted.exercises[0].sets = [aSet('new'), ...inserted.exercises[0].sets].map((s, i) => ({ ...s, set_number: i + 1 }))
    expect(ticked(run(start(inserted), [setDone('a2')]).state)).toEqual(['a2'])

    // Swapped: the sets still to do went to another exercise, in a new row, with ids of their own.
    const swapped = plain()
    swapped.exercises = [anExercise(9, [aSet('n1'), aSet('n2')]), ...swapped.exercises.slice(1)]
    const after = run(start(swapped), [setDone('b2'), setDone('a2')])
    expect(after.outcomes.map((o) => o.outcome)).toEqual(['applied', 'target_gone'])
    expect(ticked(after.state)).toEqual(['b2'])
  })

  it('6. action with another session_id, and action with no session: dropped, nothing thrown', () => {
    const other = setDone('a1', T0 + 1000, 'another-session')
    const result = run(start(), [other])
    expect(result.outcomes).toEqual([{ id: other.id, outcome: 'other_session' }])
    expect(result.state).toEqual(start())
    expect(result.ackedSeq).toBe(other.seq)
    const none = run(start(null), [setDone('a1')])
    expect(none.outcomes[0].outcome).toBe('other_session')
    expect(none.state).toEqual({ session: null, rest: null })
  })

  it("7. three set_done in a row for consecutive sets (app killed): all three ticked, rest running is the third's, counted from the third's at", () => {
    const log = [setDone('a1', T0 + 1000), setDone('a2', T0 + 150_000), setDone('a3', T0 + 300_000)]
    const { state } = run(start(), log)
    expect(ticked(state)).toEqual(['a1', 'a2', 'a3'])
    expect(state.session!.logged).toHaveLength(3)
    expect(state.rest).toEqual({ rest_id: restIdAfter(log[2].id), ends_at: T0 + 300_000 + 120_000, duration_sec: 120, after_set_uid: 'a3' })
  })

  it('8. rest_add on the running rest moves ends_at; for a rest that was replaced or is not there: rest_gone', () => {
    const rest: RunningRest = { rest_id: 'r1', ends_at: T0 + 60_000, duration_sec: 60, after_set_uid: 'a1' }
    const moved = run(start(plain(), rest), [restAdd('r1', T0 + 10_000)])
    expect(moved.outcomes[0].outcome).toBe('applied')
    expect(moved.state.rest).toEqual({ ...rest, ends_at: T0 + 90_000, duration_sec: 90 })
    // Taking time off never moves the end before the press.
    expect(run(start(plain(), rest), [restAdd('r1', T0 + 50_000, -30)]).state.rest!.ends_at).toBe(T0 + 50_000)

    const replaced = run(start(plain(), { ...rest, rest_id: 'r2' }), [restAdd('r1', T0 + 10_000)])
    expect(replaced.outcomes[0].outcome).toBe('rest_gone')
    expect(run(start(), [restAdd('r1')]).outcomes[0].outcome).toBe('rest_gone')

    const paused: RunningRest = { rest_id: 'r1', ends_at: null, duration_sec: 60, after_set_uid: 'a1', paused_remaining_ms: 20_000 }
    expect(run(start(plain(), paused), [restAdd('r1')]).state.rest).toEqual({ ...paused, duration_sec: 90, paused_remaining_ms: 50_000 })
  })

  it('8b. after the end of the rest the buttons still mean something: more rest starts one from the press, skip ends it, and no set is ticked', () => {
    const rest: RunningRest = { rest_id: 'r1', ends_at: T0 + 60_000, duration_sec: 60, after_set_uid: 'a1' }
    // At the very end and five seconds after it.
    for (const at of [T0 + 60_000, T0 + 65_000]) {
      const more = run(start(plain(), rest), [restAdd('r1', at)])
      expect(more.outcomes[0].outcome).toBe('applied')
      expect(more.state.rest).toEqual({ rest_id: 'r1', ends_at: at + 30_000, duration_sec: 30, after_set_uid: 'a1' })
      expect(ticked(more.state)).toEqual([])
    }
    const skipped = run(start(plain(), rest), [restSkip('r1', T0 + 65_000)])
    expect(skipped.outcomes[0].outcome).toBe('applied')
    expect(skipped.state.rest).toBeNull()
    expect(ticked(skipped.state)).toEqual([])
    // Less rest after the end is nothing.
    const less = run(start(plain(), rest), [restAdd('r1', T0 + 65_000, -30)])
    expect(less.outcomes[0].outcome).toBe('rest_gone')
    expect(less.state.rest).toEqual(rest)
    // The same line again changes nothing: the rest is not pushed out twice.
    const once = restAdd('r1', T0 + 65_000)
    const twice = run(run(start(plain(), rest), [once]).state, [once])
    expect(twice.outcomes[0].outcome).toBe('duplicate')
    expect(twice.state.rest!.ends_at).toBe(T0 + 95_000)
  })

  it('8c. a late "more rest" read when the app comes back, the rest already dropped for having run out: it starts after the latest tick, and only there', () => {
    // a1 was ticked from outside; its rest ran out; the app dropped it on its way back.
    const ticked1 = run(start(), [setDone('a1')])
    const restId = ticked1.state.rest!.rest_id
    const back: RemoteState = { session: ticked1.state.session, rest: null }
    const late = (uid: string | undefined): RemoteAction => {
      seq += 1
      return { id: remoteActionId(SID, seq, 'rest_add'), seq, kind: 'rest_add', session_id: SID, rest_id: restId, delta_sec: 30, base_rev: 1, at: T0 + 200_000, ...(uid && { set_uid: uid }) }
    }
    const more = run(back, [late('a1')])
    expect(more.outcomes[0].outcome).toBe('applied')
    expect(more.state.rest).toEqual({ rest_id: restId, ends_at: T0 + 230_000, duration_sec: 30, after_set_uid: 'a1' })
    expect(ticked(more.state)).toEqual(['a1'])
    // What native showed for that press is what the session now gives.
    const shown = patchSnapshot({ ...projectSnapshot(back, 1, format)!, seq: 9 }, late('a1'))
    expect(shown.rest).toEqual(projectSnapshot(run(back, [late('a1')]).state, 1, format)!.rest)
    // A press that names another set, or none (an older build), starts nothing.
    expect(run(back, [late('a2')]).outcomes[0].outcome).toBe('rest_gone')
    expect(run(back, [late(undefined)]).state.rest).toBeNull()
    // Skip with the rest already gone is nothing, on both sides.
    expect(run(back, [restSkip(restId, T0 + 200_000)]).outcomes[0].outcome).toBe('rest_gone')
  })

  it('8d. "more rest" pressed while the rest still ran, read after the app dropped that rest: the end is the one the card showed', () => {
    const ticked1 = run(start(), [setDone('a1')])
    const was = ticked1.state.rest!
    const back: RemoteState = { session: ticked1.state.session, rest: null }
    seq += 1
    const pressed: RemoteAction = {
      id: remoteActionId(SID, seq, 'rest_add'), seq, kind: 'rest_add', session_id: SID, rest_id: was.rest_id, delta_sec: 15, base_rev: 1,
      at: was.ends_at! - 20_000, set_uid: 'a1', rest_ends_at: was.ends_at!, rest_duration_sec: was.duration_sec,
    }
    // What native showed at the press, with the rest still on its card.
    const shown = patchSnapshot({ ...projectSnapshot(ticked1.state, 1, format)!, seq: 9 }, pressed).rest
    expect(shown).toEqual({ ...was, ends_at: was.ends_at! + 15_000, duration_sec: was.duration_sec + 15 })
    expect(run(back, [pressed]).state.rest).toEqual(shown)
    expect(patchSnapshot({ ...projectSnapshot(back, 1, format)!, seq: 9 }, pressed).rest).toEqual(shown)
    expect(ticked(run(back, [pressed]).state)).toEqual(['a1'])
  })

  it('9b. a skip inside the app while a "more rest" from the card is still unread: the press read last counts, and no set moves', () => {
    // Native cannot write a "more rest" after its own skip (no rest on its card). This order
    // needs a skip in the app in the moment before it reads the log.
    const ticked1 = run(start(), [setDone('a1')])
    const was = ticked1.state.rest!
    seq += 1
    const pressed: RemoteAction = {
      id: remoteActionId(SID, seq, 'rest_add'), seq, kind: 'rest_add', session_id: SID, rest_id: was.rest_id, delta_sec: 15, base_rev: 1,
      at: T0 + 30_000, set_uid: 'a1', rest_ends_at: was.ends_at!, rest_duration_sec: was.duration_sec,
    }
    const after = run({ session: ticked1.state.session, rest: null }, [pressed])
    expect(after.state.rest).toEqual({ ...was, ends_at: was.ends_at! + 15_000, duration_sec: was.duration_sec + 15 })
    expect(ticked(after.state)).toEqual(['a1'])
  })

  it('9. rest_skip then a rest_add for the same rest: the rest stays gone', () => {
    const rest: RunningRest = { rest_id: 'r1', ends_at: T0 + 60_000, duration_sec: 60, after_set_uid: 'a1' }
    const { state, outcomes } = run(start(plain(), rest), [restSkip('r1', T0 + 5000), restAdd('r1', T0 + 6000)])
    expect(outcomes.map((o) => o.outcome)).toEqual(['applied', 'rest_gone'])
    expect(state.rest).toBeNull()
    expect(state.session!.applied_actions).toHaveLength(2)
  })

  it('10. set_done on the last open set: no rest started (matches nextOpenExercise < 0)', () => {
    const session = aSession([anExercise(1, [aSet('a1', { completed: true }), aSet('a2')], { rest_seconds: 120 })])
    const { state } = run(start(session, { rest_id: 'r0', ends_at: T0 + 60_000, duration_sec: 60, after_set_uid: 'a1' }), [setDone('a2')])
    expect(ticked(state)).toEqual(['a1', 'a2'])
    expect(state.rest).toBeNull()
    // Even when the caller's rule would give one.
    const stubborn = applyRemoteActions(start(session), [setDone('a2')], { restAfter: () => 60 })
    expect(stubborn.state.rest).toBeNull()
  })

  it("11. superset round: rest follows deps.restAfter, not the exercise's own value", () => {
    const session = aSession([
      anExercise(1, [aSet('a1'), aSet('a2')], { superset_group: 1, rest_seconds: 45 }),
      anExercise(2, [aSet('b1'), aSet('b2')], { superset_group: 1, rest_seconds: 150 }),
    ])
    const first = setDone('a1', T0 + 1000)
    const mid = run(start(session), [first])
    // The round is not complete: straight on to the partner, no rest, whatever a1's exercise says.
    expect(mid.state.rest).toBeNull()
    const second = setDone('b1', T0 + 60_000)
    const round = run(mid.state, [second])
    expect(round.state.rest).toEqual({ rest_id: restIdAfter(second.id), ends_at: T0 + 60_000 + 150_000, duration_sec: 150, after_set_uid: 'b1' })
    const fixed = applyRemoteActions(start(session), [setDone('a1')], { restAfter: () => 7 })
    expect(fixed.state.rest!.duration_sec).toBe(7)
  })

  it('12. order independence where it must hold: a batch applied one at a time equals the batch applied at once', () => {
    const log = [setDone('a1', T0 + 1000)]
    log.push(restAdd(restIdAfter(log[0].id), T0 + 2000), setDone('a2', T0 + 200_000))
    log.push(restSkip(restIdAfter(log[2].id), T0 + 201_000), setDone('b1', T0 + 300_000), setDone('gone', T0 + 301_000))
    const atOnce = run(start(), log)
    let state = start()
    const outcomes: unknown[] = []
    for (const action of log) {
      const step = run(state, [action])
      state = step.state
      outcomes.push(...step.outcomes)
    }
    expect(state).toEqual(atOnce.state)
    expect(outcomes).toEqual(atOnce.outcomes)
    // And the log as it may be read back: shuffled, with repeats.
    const messy = [log[4], log[0], log[2], log[2], log[5], log[1], log[3], log[0]]
    expect(run(start(), messy).state).toEqual(atOnce.state)
  })
})

describe('what native is given to draw', () => {
  it('names the next sets in the order the app walks them, with what a tick of each would start', () => {
    const snapshot = projectSnapshot(start(), 3, format)!
    expect(snapshot).toMatchObject({ schema: 1, session_id: SID, rev: 3, finished: false, started_at: T0, rest: null, rest_step_sec: 15 })
    expect([snapshot.current!, ...snapshot.upcoming].map((x) => x.set_uid)).toEqual(['a1', 'a2', 'a3', 'b1', 'b2', 'b3'])
    expect(snapshot.current).toMatchObject({ title: 'Lift 1', detail: '45.4 kg × 8', rest_after_sec: 120, can_log: true })
    expect(snapshot.current!.position).toBe('workouts.activity.setOf {"n":"1","total":"3"}')
    // The last set of the workout starts no rest; the others the exercise's own, else the default.
    expect([snapshot.current!, ...snapshot.upcoming].map((x) => x.rest_after_sec)).toEqual([120, 120, 120, 90, 90, 0])
  })

  it('walks a superset round by round, resting once a round is complete', () => {
    const session = aSession([
      anExercise(1, [aSet('a1'), aSet('a2')], { superset_group: 1, rest_seconds: 45 }),
      anExercise(2, [aSet('b1'), aSet('b2')], { superset_group: 1, rest_seconds: 150 }),
      anExercise(3, [aSet('c1')]),
    ])
    const all = (s: ReturnType<typeof projectSnapshot>) => [s!.current!, ...s!.upcoming]
    expect(all(projectSnapshot(start(session), 1, format)).map((x) => [x.set_uid, x.rest_after_sec]))
      .toEqual([['a1', 0], ['b1', 150], ['a2', 0], ['b2', 150], ['c1', 0]])
  })

  it('while resting shows the set after the one the rest follows; holds at most nine sets; none left gives no current', () => {
    const state = run(start(), [setDone('b1')]).state
    expect(projectSnapshot(state, 1, format)!.current!.set_uid).toBe('b2')
    const long = aSession([anExercise(1, Array.from({ length: 14 }, (_, i) => aSet(`s${i}`)))])
    const snapshot = projectSnapshot(start(long), 1, format)!
    expect(snapshot.upcoming).toHaveLength(8)
    expect(snapshot.open_beyond).toBe(5)
    expect(snapshot.current!.position_short).toBe('1/14')
    // The whole snapshot is a file of native's. Only the set in front and the words travel in the
    // activity's state, which ActivityKit holds to 4 KB.
    expect(JSON.stringify(snapshot).length).toBeLessThan(9000)
    expect(JSON.stringify([snapshot.current, snapshot.labels, snapshot.rest]).length).toBeLessThan(2500)
    const done = aSession([anExercise(1, [aSet('a1', { completed: true })])])
    expect(projectSnapshot(start(done), 1, format)).toMatchObject({ current: null, upcoming: [] })
    expect(projectSnapshot(start(null), 1, format)).toBeNull()
  })

  it('14. projectSnapshot after applyRemoteActions equals the native patch result for every case in the shared fixtures file (run on both sides)', () => {
    expect(fixtures.cases.length).toBeGreaterThanOrEqual(8)
    for (const c of fixtures.cases) {
      const patched = patchSnapshot(c.snapshot as unknown as NativeSnapshot, c.action as unknown as RemoteAction)
      expect({ name: c.name, snapshot: patched }).toEqual({ name: c.name, snapshot: c.expected })
    }
    // The same presses, taken by JavaScript from a real session and drawn again, give what native showed.
    let state = start()
    let native: NativeSnapshot = { ...projectSnapshot(state, 1, format)!, seq: 1 }
    for (let i = 0; i < 6; i++) {
      const at = T0 + i * 200_000
      const press: RemoteAction = native.rest && i % 2
        ? { id: remoteActionId(SID, native.seq, 'rest_add'), seq: native.seq, kind: 'rest_add', session_id: SID, rest_id: native.rest.rest_id, delta_sec: 30, base_rev: 1, at }
        : { id: remoteActionId(SID, native.seq, 'set_done'), seq: native.seq, kind: 'set_done', session_id: SID, set_uid: native.current!.set_uid, base_rev: 1, at }
      native = patchSnapshot(native, press)
      state = run(state, [press]).state
      const drawn = projectSnapshot(state, 1, format)!
      expect({ current: native.current, upcoming: native.upcoming, rest: native.rest })
        .toEqual({ current: drawn.current, upcoming: drawn.upcoming, rest: drawn.rest })
    }
  })

  it('undo takes back the tick it names, once: the set is open and in front again, its rest gone, and a replay changes nothing', () => {
    const tickAt = (n: number, uid = 'a1'): RemoteAction => ({ id: remoteActionId(SID, n, 'set_done'), seq: n, kind: 'set_done', session_id: SID, set_uid: uid, base_rev: 1, at: T0 + n * 1000 })
    const ticked = run(start(), [tickAt(1)])
    const tick = remoteActionId(SID, 1, 'set_done')
    const undo: RemoteAction = { id: remoteActionId(SID, 2, 'undo'), seq: 2, kind: 'undo', session_id: SID, log_id: tick, base_rev: 1, at: T0 + 5000 }
    const back = run(ticked.state, [undo])
    expect(back.outcomes).toEqual([{ id: undo.id, outcome: 'applied' }])
    const set = setOf(back.state, 'a1')
    expect({ completed: set.completed, log_id: set.log_id, done_at: set.done_at }).toEqual({ completed: false, log_id: undefined, done_at: undefined })
    expect(back.state.session!.logged).toEqual([])
    expect(back.state.rest).toBeNull()
    expect(back.state.session!.front_uid).toBe('a1')
    expect(projectSnapshot(back.state, 1, format)).toMatchObject({ current: { set_uid: 'a1' }, last_done: null })
    // The same line again, and the tick it took back again: nothing moves.
    const again = run(back.state, [undo, tickAt(1)])
    expect(again.outcomes.map((o) => o.outcome)).toEqual(['duplicate', 'duplicate'])
    expect(again.state.session).toEqual(back.state.session)
    // A tick that is not there any more.
    const gone: RemoteAction = { ...undo, id: remoteActionId(SID, 3, 'undo'), seq: 3 }
    expect(run(back.state, [gone]).outcomes).toEqual([{ id: gone.id, outcome: 'target_gone' }])
    // Only the latest tick: after another one the press is void.
    const two = run(ticked.state, [tickAt(5, 'a2')])
    const late: RemoteAction = { ...undo, id: remoteActionId(SID, 6, 'undo'), seq: 6 }
    expect(run(two.state, [late]).outcomes).toEqual([{ id: late.id, outcome: 'target_gone' }])
    expect(setOf(run(two.state, [late]).state, 'a1').completed).toBe(true)
    // The next tick, here or outside, lets the order be the usual one again.
    const next = run(back.state, [tickAt(4)])
    expect(next.state.session!.front_uid).toBeUndefined()
    expect(projectSnapshot(next.state, 1, format)).toMatchObject({ current: { set_uid: 'a2' }, last_done: { log_id: remoteActionId(SID, 4, 'set_done'), target: { set_uid: 'a1' } } })
  })

  it('the card: a set in a superset says its place in it first, and a time to hold reads as a length, not a clock', () => {
    const real = snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs })
    const pair = [
      anExercise(1, [aSet('a1'), aSet('a2')], { superset_group: 1 }),
      anExercise(2, [aSet('b1'), aSet('b2')], { superset_group: 1 }),
      anExercise(3, [aSet('c1'), aSet('c2')]),
    ]
    const faces = pair.map((_, i) => real.face!(pair, i, 0, pair[i].sets[0]))
    expect(faces[0].under.startsWith('A1 · ')).toBe(true)
    expect(faces[1].under.startsWith('A2 · ')).toBe(true)
    expect(faces[2].under.startsWith('workouts.activity.setOf')).toBe(true)
    const hold = (seconds: number) => {
      const rows = [anExercise(4, [aSet('p1', { target_reps: 0, target_weight: 0, target_duration: seconds })], { exercise: { id: 4, name: 'Plank', tracking_type: 'time' } as ActiveSessionExercise['exercise'] })]
      return real.face!(rows, 0, 0, rows[0].sets[0])
    }
    expect(hold(45).short).toBe('workouts.activity.holdSeconds {"n":"45"}')
    expect(hold(90).short).toBe('workouts.activity.holdMinutes {"m":"1","s":"30"}')
    expect(hold(45).big).toBe('0:45')
  })

  it('the card: the figure is named after the catalogue exercise, and an own exercise has none', () => {
    const real = snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs })
    const face = (exercise: Partial<NonNullable<ActiveSessionExercise['exercise']>>, format = real) => {
      const rows = [anExercise(1, [aSet('a1')], { exercise: { id: 1, ...exercise } as ActiveSessionExercise['exercise'] })]
      return format.face!(rows, 0, 0, rows[0].sets[0])
    }
    expect(face({ name: 'Barbell Squat' }).figure).toBe('barbell-squat')
    expect(face({ name: '3/4 Sit-Up' }).figure).toBe('3-4-sit-up')
    expect(face({ name: 'Mi sentadilla', catalog_name: 'Barbell Squat' }).figure).toBe('barbell-squat')
    expect(face({ name: 'Barbell Squat', is_custom: true }).figure).toBe('')
    expect(face({ name: '' }).figure).toBe('')
    // A build with its own table of figures names them itself.
    const own = snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs, figure: () => 'held-under-another-name' })
    expect(face({ name: 'Barbell Squat' }, own).figure).toBe('held-under-another-name')
  })

  it('the card: the number in parts, the bar as letters, the gear by name, and a stale sentence that stays true', () => {
    const real = snapshotFormat({ t, unit: 'kg', unitKnown: true, prefs })
    const rows = [
      anExercise(1, [aSet('a1', { completed: true, log_id: 'x', done_at: T0 + 60_000 }), aSet('a2'), aSet('a3')], { exercise: { id: 1, name: 'Squat', equipment: 'barbell' } as ActiveSessionExercise['exercise'] }),
      anExercise(2, [aSet('b1')], { exercise: { id: 2, name: 'Leg Press', equipment: 'machine' } as ActiveSessionExercise['exercise'] }),
    ]
    const snapshot = projectSnapshot(start(aSession(rows)), 1, real)!
    const face = snapshot.current!.face!
    expect(face).toMatchObject({ unit: 'kg', marks: 'b>o', picture: 'barbell', side: '' })
    expect(face.small).toMatch(/^× \d+$/)
    expect(face.short).toBe(`${face.big}×${face.small.slice(2)}`)
    expect(face.done).toContain('workouts.activity.setDone')
    // The last set of the exercise says what comes then; an exercise with no drawing names none.
    expect(snapshot.upcoming[0].face).toMatchObject({ marks: 'bb>' })
    expect(snapshot.upcoming[0].face!.side).toContain('workouts.activity.then')
    expect(snapshot.upcoming[1].face).toMatchObject({ picture: '' })
    // Half an hour after the last set done, with the minute it was done at.
    expect(snapshot.stale_at).toBe(T0 + 60_000 + 30 * 60_000)
    expect(snapshot.stale_label).toContain('workouts.activity.noSetSince')
    expect(typeof snapshot.stale_since).toBe('number')
    expect(snapshot.sets_done).toBe('1')
    // No weight: the reps are the number.
    const body = anExercise(3, [aSet('c1', { target_weight: 0, target_reps: 8 })])
    expect(projectSnapshot(start(aSession([body])), 1, real)!.current!.face).toMatchObject({ big: '8', small: '' })
  })

  it('15. can_log is false for a timed set with no duration, a set with a running stopwatch, and while the unit question is pending', () => {
    const timed = anExercise(1, [aSet('t1', { target_reps: 0, target_weight: 0 })], { exercise: { id: 1, name: 'Plank', tracking_type: 'time' } as ActiveSessionExercise['exercise'] })
    expect(canLogBlind(aSession([timed]), timed, timed.sets[0], true)).toBe(false)
    const withTarget = { ...timed, sets: [aSet('t1', { target_reps: 0, target_weight: 0, target_duration: 30 })] }
    expect(canLogBlind(aSession([withTarget]), withTarget, withTarget.sets[0], true)).toBe(true)

    const running = anExercise(1, [aSet('a1'), aSet('a2', { timer_started_at: T0 })])
    expect(canLogBlind(aSession([running]), running, running.sets[0], true)).toBe(false)

    const typed = anExercise(1, [aSet('a1', { target_weight: 0, actual_weight: 60 })])
    expect(canLogBlind(aSession([typed]), typed, typed.sets[0], false)).toBe(false)
    expect(canLogBlind(aSession([typed]), typed, typed.sets[0], true)).toBe(true)
    const planned = anExercise(1, [aSet('a1')])
    expect(canLogBlind(aSession([planned]), planned, planned.sets[0], false)).toBe(true)

    const unknown = snapshotFormat({ t, unit: '', unitKnown: false, prefs })
    expect(projectSnapshot(start(aSession([typed])), 1, unknown)!.current!.can_log).toBe(false)
    expect(projectSnapshot(start(aSession([running])), 1, format)!.current!.can_log).toBe(false)
  })
})

// Cases 16 to 19 are about the native half. Here they are pinned on its model; the Swift itself is
// run through the same cases on the macOS runner (apps/app/modules/workout-activity/ios/tests).
const nativeModel = createNativeActivityModel

describe('the native log, as a model', () => {
  const published = (): NativeSnapshot => ({ ...projectSnapshot(start(), 1, format)!, seq: 1 })

  it('16. two perform() calls with the same render_seq: one line in the log', () => {
    const native = nativeModel(published())
    expect(native.press('set_done', SID, 1, T0 + 1000)).toBe(true)
    expect(native.press('set_done', SID, 1, T0 + 1001)).toBe(false)
    // The button that came under the finger with the redraw is not meant: nothing within half a second.
    expect(native.press('rest_skip', SID, native.snapshot!.seq, T0 + 1400)).toBe(false)
    expect(native.log).toHaveLength(1)
    expect(native.log).toHaveLength(1)
    expect(native.snapshot!.current!.set_uid).toBe('a2')
  })

  it('16b. the rest has run out and nothing redrew the card: more rest and skip are taken, a second tap right after a skip is not, and no set is logged', () => {
    const native = nativeModel(published())
    native.press('set_done', SID, 1, T0 + 1000)
    const ends = native.snapshot!.rest!.ends_at!
    // Five seconds after the end: more rest starts a rest from the press.
    expect(native.press('rest_add', SID, native.snapshot!.seq, ends + 5000)).toBe(true)
    expect(native.snapshot!.rest).toMatchObject({ ends_at: ends + 5000 + native.snapshot!.rest_step_sec * 1000, duration_sec: native.snapshot!.rest_step_sec, after_set_uid: 'a1' })
    expect(native.log[1]).toMatchObject({ kind: 'rest_add', set_uid: 'a1' })
    // That one runs out too; skip ends it, and the tap that follows lands on "done": dropped.
    const over = native.snapshot!.rest!.ends_at! + 5000
    expect(native.press('rest_skip', SID, native.snapshot!.seq, over)).toBe(true)
    expect(native.snapshot!.rest).toBeNull()
    expect(native.press('set_done', SID, native.snapshot!.seq, over + 150)).toBe(false)
    expect(native.press('rest_skip', SID, native.snapshot!.seq, over + 300)).toBe(false)
    expect(native.log.map((a) => a.kind)).toEqual(['set_done', 'rest_add', 'rest_skip'])
    expect(native.snapshot!.current!.set_uid).toBe('a2')
    // The app comes back and takes all of it in: one set done, no rest, the same as native shows.
    const taken = run(start(), native.log)
    expect(ticked(taken.state)).toEqual(['a1'])
    expect(projectSnapshot(taken.state, 1, format)!.rest).toBeNull()
  })

  it('17. perform() with a stale render_seq, a finished snapshot, another session_id, or past 8 h: no line', () => {
    expect(nativeModel(published()).press('set_done', SID, 7, T0)).toBe(false)
    expect(nativeModel({ ...published(), finished: true }).press('set_done', SID, 1, T0)).toBe(false)
    expect(nativeModel(published()).press('set_done', 'another', 1, T0)).toBe(false)
    expect(nativeModel(published()).press('set_done', SID, 1, T0 + 8 * 3600 * 1000 + 1)).toBe(false)
    expect(nativeModel(null).press('set_done', SID, 1, T0)).toBe(false)
    const native = nativeModel(published())
    native.press('rest_skip', SID, 1, T0)
    expect(native.log).toHaveLength(0)
  })

  it('18. publish(acked_seq) while a later action is in the log: that action stays, and the stored snapshot shows it', () => {
    const native = nativeModel(published())
    native.press('set_done', SID, 1, T0 + 1000)
    const drained = run(start(), native.log)
    // A second press lands while JavaScript is writing.
    native.press('set_done', SID, native.snapshot!.seq, T0 + 200_000)
    native.publishNow(projectSnapshot(drained.state, 2, format)!, drained.ackedSeq)
    expect(drained.ackedSeq).toBe(drained.state.session!.remote_seq)
    expect(native.log.map((a) => a.kind === 'set_done' && a.set_uid)).toEqual(['a2'])
    expect(native.snapshot!.current!.set_uid).toBe('a3')
    expect(native.snapshot!.rest!.after_set_uid).toBe('a2')
    // And when JavaScript takes that one in, nothing is counted twice.
    const second = run(drained.state, native.log)
    expect(ticked(second.state)).toEqual(['a1', 'a2'])
  })

  it('19. the append is on disk before Activity.update is called (kill after append, restart: the line is there)', () => {
    const native = nativeModel(published())
    native.press('set_done', SID, 1, T0 + 1000)
    expect(native.events).toEqual(['append', 'update'])
    // Killed before the redraw: the line alone is enough for JavaScript to count the set.
    expect(ticked(run(start(), native.log).state)).toEqual(['a1'])
  })
})

// A small seeded generator: the same seed gives the same run, so a failure can be read again.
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

describe('13. property: any interleaving of local ticks and remote actions, with any prefix replayed any number of times', () => {
  it('never yields a set with two log_ids in logged, and logged.length equals the number of completed sets', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = rng(seed)
      let state = start()
      let native = nativeModel({ ...projectSnapshot(state, 1, format)!, seq: 1 })
      const everPressed: RemoteAction[] = []
      let now = T0
      let local = 0
      const check = () => {
        const sets = state.session!.exercises.flatMap((e) => e.sets)
        const done = sets.filter((s) => s.completed)
        const ids = done.map((s) => s.log_id)
        expect({ seed, ids: new Set(ids).size }).toEqual({ seed, ids: done.length })
        expect({ seed, logged: [...(state.session!.logged ?? [])].sort() }).toEqual({ seed, logged: [...ids].sort() })
      }
      for (let step = 0; step < 40; step++) {
        now += 1000 + r.int(60_000)
        const what = r.int(10)
        if (what < 4) {
          const seen = native.log.length
          native.press(r.pick(['set_done', 'set_done', 'set_done', 'rest_add', 'rest_skip', 'undo'] as const), SID, native.snapshot!.seq - (r.int(6) === 0 ? 1 : 0), now)
          everPressed.push(...native.log.slice(seen))
        } else if (what < 6) {
          // A tick in the app: any open set. The app takes the log in before anyone can touch a set
          // (createActivitySync never publishes without it), so native never has an older line to
          // lay over a newer picture.
          state = run(state, native.log).state
          const open = state.session!.exercises.flatMap((e, i) => e.sets.map((s, j) => ({ s, i, j }))).filter((x) => !x.s.completed)
          if (open.length) {
            const { s, i, j } = r.pick(open)
            local += 1
            // As the app does it: the tick ends the rest that was on, then native is told.
            state = { session: tickSet(state.session!, i, j, now, `local-${local}`), rest: null }
            native.publishNow(projectSnapshot(state, 1, format)!, state.session!.remote_seq ?? 0)
          }
        } else if (what < 8) {
          // JavaScript wakes: reads the log, maybe twice, maybe with everything ever pressed, in any order.
          const read = r.int(3) === 0 ? [...everPressed, ...native.log] : [...native.log, ...(r.int(2) ? native.log : [])]
          read.sort(() => r.next() - 0.5)
          const result = run(state, read)
          state = result.state
          // The app is sometimes killed before it can tell native: the lines stay and come again.
          if (r.int(4)) native.publishNow(projectSnapshot(state, 1, format)!, result.ackedSeq)
        } else {
          const replay = everPressed.slice(0, r.int(everPressed.length + 1))
          state = run(state, replay).state
        }
        check()
        // Both agree at every moment: what native shows is what the session will give once
        // JavaScript has taken in the lines still waiting.
        const ahead = projectSnapshot(run(state, native.log).state, 1, format)!
        expect({ seed, step, current: native.snapshot!.current, upcoming: native.snapshot!.upcoming, rest: native.snapshot!.rest })
          .toEqual({ seed, step, current: ahead.current, upcoming: ahead.upcoming, rest: ahead.rest })
      }
      const last = run(state, [...everPressed, ...native.log])
      state = last.state
      native.publishNow(projectSnapshot(state, 1, format)!, last.ackedSeq)
      check()
      // None lost: every press that was written down names a set that is now done.
      const undone = new Set(everPressed.map((a) => (a.kind === 'undo' ? a.log_id : '')))
      for (const a of everPressed) if (a.kind === 'set_done' && !undone.has(a.id)) expect({ seed, uid: a.set_uid, done: setOf(state, a.set_uid).completed }).toEqual({ seed, uid: a.set_uid, done: true })
      // Both agree: with the log empty, native shows exactly what the session gives.
      expect(native.log).toEqual([])
      const drawn = projectSnapshot(state, 1, format)!
      expect({ seed, current: native.snapshot!.current, upcoming: native.snapshot!.upcoming, rest: native.snapshot!.rest })
        .toEqual({ seed, current: drawn.current, upcoming: drawn.upcoming, rest: drawn.rest })
    }
  })
})
