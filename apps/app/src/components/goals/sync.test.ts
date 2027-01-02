import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createPhone } from '@lyftr/shared/src/phone/client'
import { nodeSource } from '@lyftr/shared/src/phone/testing/nodeDriver'
import { docsOf, QUIET, type KeptDoc } from '@lyftr/shared/src/pro/goals/kept'
import type { GoalState } from '@lyftr/shared/src/pro/goals/next'
import { client, useAuthStore, useServerStore } from '../../lib/lyftr'
import { tellReceived } from '../../lib/received'
import { forgetGoals } from '../../lib/goalsStorage'
import { renderHook } from '@testing-library/react-native'
import { earnedNow, moveOfKept, readWorkouts, useGoalData } from './data'
import { addMove, keep, loadGoals, syncGoals, useGoalStore, wear } from './store'

jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router'), useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]) }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const goal = (more: Partial<GoalState> = {}): GoalState => ({ goal: 'pushups', began: '2026-03-01', start: 2, moves: [], sessions: [], ...more })
const session = (day: string) => ({ started_at: `${day}T10:00:00.000Z`, step: 2 })

/** The account, or the server: the later write stands. */
let held: Map<string, KeptDoc>
let down = false
let person = 0
const list = () => jest.spyOn(client.keptAPI, 'list').mockImplementation(async () => {
  if (down) throw Object.assign(new Error('not found'), { response: { status: 404 } })
  return JSON.parse(JSON.stringify([...held.values()]))
})
const put = () => jest.spyOn(client.keptAPI, 'put').mockImplementation(async (docs) => {
  if (down) throw new Error('no network')
  const ignored: string[] = []
  for (const d of docs) {
    const at = d.edited_at ?? new Date().toISOString()
    if (at >= (held.get(d.uid)?.edited_at ?? '')) held.set(d.uid, { ...d, edited_at: at })
    else ignored.push(d.uid)
  }
  return { ignored }
})

const signIn = (id: number) => {
  useServerStore.setState({ serverUrl: 'http://box' })
  useAuthStore.setState({ user: { id } as never, isAuthenticated: true })
}
const key = () => `lyftr_goals:${person}@http://box`
const state = () => useGoalStore.getState()
/** Puts the app down and takes it up again, as after a restart. */
const restart = async () => {
  useAuthStore.setState({ isAuthenticated: false, user: null })
  signIn(person)
  await loadGoals()
  await syncGoals()
}

let puts: jest.SpyInstance
beforeEach(async () => {
  jest.restoreAllMocks()
  held = new Map()
  down = false
  await AsyncStorage.clear()
  useAuthStore.setState({ isAuthenticated: false, user: null })
  person += 1
  signIn(person)
  list()
  puts = put()
})

it('brings a goal back to a new phone', async () => {
  for (const d of docsOf({ ...state(), current: 'pushups', states: { pushups: goal({ sessions: [session('2026-03-02')] }) } })) held.set(d.uid, { ...d, edited_at: '2026-03-02T10:00:00.000Z' })
  await loadGoals()
  expect(state().ready).toBe(true)
  expect(state().current).toBe('pushups')
  expect(state().states.pushups!.sessions).toEqual([session('2026-03-02')])
  expect(puts).not.toHaveBeenCalled()
})

it('sends a goal an earlier build kept on the phone, without standing over the account', async () => {
  await AsyncStorage.setItem(key(), JSON.stringify({ current: 'pushups', states: { pushups: goal({ sessions: [session('2026-03-02')] }) }, remind: true }))
  held.set('goal-c-why', { uid: 'goal-c-why', kind: 'goal', day: null, body: { part: 'choice', field: 'why', value: 'fun' }, edited_at: '2026-03-02T10:00:00.000Z' })
  await loadGoals()
  await syncGoals()
  expect([...held.keys()]).toEqual(expect.arrayContaining(['goal-pushups-b-2026-03-01-2', `goal-pushups-s-${Date.parse(session('2026-03-02').started_at)}`, 'goal-c-current']))
  expect(held.get('goal-c-current')!.edited_at).toBe(QUIET)
  expect([...held.keys()]).not.toContain('goal-c-aim')
  expect(state()).toMatchObject({ why: 'fun', remind: true })
  // A second start sends nothing again.
  puts.mockClear()
  await restart()
  expect(puts).not.toHaveBeenCalled()
})

it('keeps everything on a server without the page, and sends it once the server has it', async () => {
  down = true
  await loadGoals()
  keep({ current: 'pushups', states: { pushups: goal() } })
  addMove('pushups', 3)
  await syncGoals()
  await restart()
  expect(state().states.pushups!.moves).toHaveLength(1)
  down = false
  await syncGoals()
  expect([...held.values()].filter((d) => d.body.part === 'move')).toHaveLength(1)
})

it('adds what another phone did to what was done here offline', async () => {
  down = true
  await loadGoals()
  keep({ states: { pushups: goal({ sessions: [session('2026-03-02')] }) } })
  await syncGoals()
  down = false
  for (const d of docsOf({ ...state(), states: { pushups: goal({ sessions: [session('2026-03-03')] }) } })) if (!held.has(d.uid)) held.set(d.uid, { ...d, edited_at: '2026-03-03T10:00:00.000Z' })
  await syncGoals()
  expect(state().states.pushups!.sessions).toEqual([session('2026-03-02'), session('2026-03-03')])
  expect([...held.values()].filter((d) => d.body.part === 'session')).toHaveLength(2)
})

it('takes what came from another phone', async () => {
  await loadGoals()
  keep({ states: { pushups: goal() } })
  wear('belt', true)
  await syncGoals()
  held.set('goal-c-worn', { uid: 'goal-c-worn', kind: 'goal', day: null, body: { part: 'choice', field: 'worn', value: ['medal'] }, edited_at: '2999-01-01T00:00:00.000Z' })
  tellReceived()
  await syncGoals()
  expect(state().worn).toEqual(['medal'])
})

it('finds the exercise a goal is logged as by its name', async () => {
  held.set('goal-ex-floor_pushup', { uid: 'goal-ex-floor_pushup', kind: 'goal', day: null, body: { part: 'exercise', move: 'floor_pushup', name: 'Pushups', custom: false }, edited_at: '2026-03-01T00:00:00.000Z' })
  jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([{ id: 7, name: 'Pushups', is_custom: false }] as never)
  await loadGoals()
  await syncGoals()
  expect(state().exercises.floor_pushup).toMatchObject({ id: 7 })
})

it('leaves nothing for the next person once the phone is erased', async () => {
  await loadGoals()
  keep({ current: 'pushups', states: { pushups: goal() } })
  await syncGoals()
  await forgetGoals(`${person}@http://box`)
  useAuthStore.setState({ isAuthenticated: false, user: null })
  expect(await AsyncStorage.getItem(key())).toBeNull()
  expect(state().current).toBeNull()
})

/** The phone's own keptAPI, as the hosted app has it. */
async function onThePhone(hold: () => Promise<void> = async () => {}) {
  const real = createPhone({ source: nodeSource(join(mkdtempSync(join(tmpdir(), 'goals-')), 'p.db')), catalogue: () => [], version: '1' })
  await real.start()
  const api = real.backend({ onHistoryChanged: () => {} }).keptAPI
  jest.spyOn(client.keptAPI, 'list').mockImplementation((kind) => api.list(kind))
  jest.spyOn(client.keptAPI, 'put').mockImplementation(async (docs) => { await hold(); return api.put(docs) })
  return api
}

it('does not let a slow write undo what was done meanwhile', async () => {
  let release = () => {}
  let held: Promise<void> | null = null
  // What the screen holds each time something is written: it never goes back.
  const onScreen: number[] = []
  await onThePhone(async () => {
    onScreen.push(state().states.pushups?.sessions?.[0]?.confirmed?.length ?? 0)
    await held
  })
  await loadGoals()
  keep({ states: { pushups: goal() } })
  await syncGoals()
  held = new Promise<void>((done) => { release = done })
  const tick = (confirmed: number) => keep({ states: { pushups: goal({ sessions: [{ ...session('2026-03-02'), confirmed: Array(confirmed).fill({ move: 'wall_pushup', reps: 5 }) }] }) } })
  tick(1)
  await new Promise((r) => setTimeout(r, 20))
  tick(2)
  // The first write lands well after the second tick.
  await new Promise((r) => setTimeout(r, 20))
  release()
  await syncGoals()
  await syncGoals()
  expect(onScreen.filter((n) => n > 0)).toEqual([1, 2])
  expect(state().states.pushups!.sessions![0].confirmed).toHaveLength(2)
})

it('writes after whatever it has seen, also from a clock ahead of this one', async () => {
  const ahead = new Date(Date.now() + 3_600_000).toISOString()
  held.set('goal-c-why', { uid: 'goal-c-why', kind: 'goal', day: null, body: { part: 'choice', field: 'why', value: 'fun' }, edited_at: ahead })
  await loadGoals()
  keep({ why: 'strong' })
  await syncGoals()
  expect(held.get('goal-c-why')!.body.value).toBe('strong')
  expect(state().why).toBe('strong')
})

it('sends again what the account did not take, until it has seen what stands over it', async () => {
  await loadGoals()
  puts.mockImplementationOnce(async (docs: KeptDoc[]) => ({ ignored: docs.map((d) => d.uid) }))
  keep({ why: 'strong' })
  await syncGoals()
  await syncGoals()
  expect(held.get('goal-c-why')!.body.value).toBe('strong')
})

it('does not send a refused document again and again, and says it is not saved', async () => {
  await loadGoals()
  const refuse = Object.assign(new Error('no room'), { response: { status: 422 } })
  puts.mockImplementation(async (docs: KeptDoc[]) => {
    if (docs.some((d) => d.body.field === 'why')) throw refuse
    for (const d of docs) held.set(d.uid, d)
    return { ignored: [] }
  })
  keep({ why: 'strong', aim: 4 })
  await syncGoals()
  expect(held.has('goal-c-aim')).toBe(true)
  expect(state().unsaved).toBe(true)
  puts.mockClear()
  await syncGoals()
  await restart()
  expect(puts).not.toHaveBeenCalled()
  expect(state().unsaved).toBe(true)
})

it('records a move with what this phone knew', async () => {
  await loadGoals()
  keep({ states: { pushups: goal({ sessions: [session('2026-03-02')] }) } })
  addMove('pushups', 3)
  expect(state().states.pushups!.moves[0]).toMatchObject({ n: 1, from: 2, after: session('2026-03-02').started_at })
})

it.each([
  ['build 7', {}],
  ['the first build that synced', { unsent: { 'goal-c-why': '2026-03-02T10:00:00.000Z' } }],
])('loads a goal kept by %s', async (_, more) => {
  held.set('goal-ex-floor_pushup', { uid: 'goal-ex-floor_pushup', kind: 'goal', day: null, body: { part: 'exercise', move: 'floor_pushup', name: 'Pushups', custom: false }, edited_at: '2026-03-01T00:00:00.000Z' })
  jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([{ id: 7, uid: 'Pushups', name: 'Pushups', is_custom: false }] as never)
  const moves = [{ at: '2026-03-03T10:00:00.000Z', day: '2026-03-03', to: 3 }]
  await AsyncStorage.setItem(key(), JSON.stringify({ current: 'pushups', why: 'fun', states: { pushups: goal({ moves, sessions: [session('2026-03-02')] }) }, ...more }))
  await loadGoals()
  await syncGoals()
  expect(state()).toMatchObject({ ready: true, current: 'pushups', why: 'fun', won: { gear: [], plates: [], reached: [] }, exercises: { floor_pushup: { id: 7 } } })
  expect(state().states.pushups!.moves).toEqual([{ ...moves[0], n: 1, from: 2 }])
})

it('counts what either phone logs a move as, whatever it is called now', async () => {
  for (const uid of ['aaa', 'bbb']) held.set(`goal-ex-knee_pushup-${uid}`, { uid: `goal-ex-knee_pushup-${uid}`, kind: 'goal', day: null, body: { part: 'exercise', move: 'knee_pushup', uid, name: 'Knee push-up', custom: true }, edited_at: '2026-03-01T00:00:00.000Z' })
  jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([{ id: 9, uid: 'bbb', name: 'Renamed', is_custom: true }] as never)
  await loadGoals()
  await syncGoals()
  expect(state().exercises.knee_pushup).toMatchObject({ id: 9 })
  const moveOf = moveOfKept(state().exercises)
  expect(moveOf({ exercise_id: 4, exercise: { uid: 'aaa' } } as never)).toBe('knee_pushup')
})

it('keeps a medal when the workouts that earned it are no longer read', async () => {
  held.set('goal-won-gear-medal', { uid: 'goal-won-gear-medal', kind: 'goal', day: null, body: { part: 'won', what: 'gear', value: 'medal' }, edited_at: '2026-03-01T00:00:00.000Z' })
  held.set('goal-won-reached-pushups', { uid: 'goal-won-reached-pushups', kind: 'goal', day: null, body: { part: 'won', what: 'reached', value: 'pushups' }, edited_at: '2026-03-01T00:00:00.000Z' })
  await loadGoals()
  expect(earnedNow(state(), [], '2027-01-01').gear).toContain('medal')
})

it('stores what the workouts have earned', async () => {
  const s = session('2026-03-02')
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([{ id: 1, started_at: s.started_at, tz_offset_minutes: 0, exercises: [] }] as never)
  await loadGoals()
  keep({ current: 'pushups', states: { pushups: goal({ sessions: [s] }) } })
  await readWorkouts()
  expect(state().won.gear).toContain('headband')
  await syncGoals()
  expect(held.has('goal-won-gear-headband')).toBe(true)
})

it('reads back to the first goal workout, however many have been done since', async () => {
  const s = session('2026-03-02')
  const later = Array.from({ length: 100 }, (_, i) => ({ id: i + 2, started_at: new Date(Date.parse(s.started_at) + (101 - i) * 86_400_000).toISOString(), tz_offset_minutes: 0, exercises: [] }))
  const list = jest.spyOn(client.workoutAPI, 'list').mockImplementation(async (params) => ((params as { offset?: number })?.offset ? [{ id: 1, started_at: s.started_at, tz_offset_minutes: 0, exercises: [] }] : later) as never)
  await loadGoals()
  keep({ states: { pushups: goal({ sessions: [s] }) } })
  await readWorkouts()
  expect(list).toHaveBeenCalledWith({ limit: 100, offset: 100 })
  expect(state().seen.map((w) => w.started_at)).toContain(s.started_at)
})

describe('a goal of a later app, beside a known one', () => {
  const later = (uid: string, body: object): KeptDoc => ({ uid: `goal-${uid}`, kind: 'goal', day: null, body, edited_at: '2026-03-02T10:00:00.000Z' })
  const LATER = [
    later('squat-b-2026-03-01-2', { part: 'begin', goal: 'squat', began: '2026-03-01', start: 2 }),
    later('squat-s-1', { part: 'session', goal: 'squat', value: { started_at: '2026-03-02T10:00:00.000Z', step: 2 } }),
    later('c-current', { part: 'choice', field: 'current', value: 'squat' }),
    later('c-worn', { part: 'choice', field: 'worn', value: ['cape'] }),
    later('won-plates-squat-3', { part: 'won', what: 'plates', value: 'squat-3' }),
    later('won-reached-squat', { part: 'won', what: 'reached', value: 'squat' }),
    later('ex-goblet-u1', { part: 'exercise', move: 'goblet_squat', uid: 'u1', name: 'Goblet squat', custom: false }),
    later('c-days', { part: 'choice', field: 'days', value: { mon: true } }),
    later('c-why', { part: 'choice', field: 'why', value: ['fun'] }),
    later('squat-x-1', { part: 'photo', goal: 'squat', value: 1 }),
  ]
  const untouched = () => { for (const d of LATER) expect(held.get(d.uid)).toEqual(d) }

  it('reads the known one, and leaves the other as it is', async () => {
    for (const d of LATER) held.set(d.uid, d)
    for (const d of docsOf({ ...state(), states: { pushups: goal({ sessions: [session('2026-03-02')] }) } })) if (!held.has(d.uid)) held.set(d.uid, { ...d, edited_at: '2026-03-02T10:00:00.000Z' })
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([])
    await loadGoals()
    await readWorkouts()
    const { result } = await renderHook(() => useGoalData())
    expect(Object.keys(result.current.states)).toEqual(['pushups'])
    expect(result.current.current).toBeNull()
    expect(result.current.earned.plates.map((p) => p.goal)).toEqual(['pushups'])
    // What is done here goes up; nothing of the other is written again.
    addMove('pushups', 3)
    await syncGoals()
    await restart()
    expect(state().states.pushups!.moves).toHaveLength(1)
    untouched()
  })

  it('is no trouble alone, nor where an earlier start kept it on the phone', async () => {
    for (const d of LATER) held.set(d.uid, d)
    down = true
    const squat = { goal: 'squat', began: '2026-03-01', start: 2, moves: [], sessions: [] }
    await AsyncStorage.setItem(key(), JSON.stringify({ current: 'squat', worn: 'cape', days: { mon: true }, states: { squat, pushups: goal() }, won: { gear: [], plates: ['squat-1'], reached: ['squat'] } }))
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([])
    await loadGoals()
    await readWorkouts()
    const { result } = await renderHook(() => useGoalData())
    expect(Object.keys(result.current.states)).toEqual(['pushups'])
    expect(result.current).toMatchObject({ current: null, worn: [], days: null })
    keep({ freeTold: true })
    expect(JSON.parse((await AsyncStorage.getItem(key()))!).states).toMatchObject({ squat, pushups: { goal: 'pushups' } })
    down = false
    await syncGoals()
    untouched()
  })
})
