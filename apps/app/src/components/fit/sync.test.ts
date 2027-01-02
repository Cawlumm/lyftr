// The changed week on a server of one's own: two phones, a new phone, and a server without the page.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { i18n, todayStr, weekStartOf, type Exercise, type Program } from '@lyftr/shared'
import roles from '@lyftr/shared/src/utils/starterPlans.json'
import type { KeptDoc } from '@lyftr/shared/src/pro/goals/kept'
import { previewWeek } from '@lyftr/shared/src/pro/week'
import { bareExercise, numbered } from '@lyftr/shared/src/pro/weekDoc'
import { client, useAuthStore, useServerStore } from '../../lib/lyftr'
import { agreeWeek, loadFit, syncFit, undoWeek, useFitKept, useFitStore } from './store'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const today = todayStr()
const exercise = (id: number, name: string, muscle_group: string, equipment = 'barbell'): Exercise =>
  ({ id, uid: `ex-${id}`, name, muscle_group, equipment, category: 'strength', secondary_muscles: [], description: '' })
const catalogue = [exercise(1, 'Barbell Bench Press - Medium Grip', 'chest'), exercise(2, 'Bent Over Barbell Row', 'middle-back'), exercise(3, 'Pushups', 'chest', 'body-only')]
const plan = (id = 5): Program => ({
  id, uid: `p-${id}`, name: 'Mine', created_at: '2026-01-01T00:00:00Z', current_day_index: 0, done_day_ids: [],
  days: [0, 1].map((i) => ({
    id: id * 10 + i, uid: `d-${id}-${i}`, order_index: i, is_rest_day: false, name: `Day ${i + 1}`,
    exercises: [{
      id: id * 100 + i, uid: `r-${id}-${i}`, exercise_id: i + 1, exercise: catalogue[i], rest_seconds: 90, superset_group: null, notes: '',
      sets: [1, 2, 3].map((n) => ({ id: id * 1000 + i * 10 + n, uid: `s-${id}-${i}-${n}`, set_number: n, target_reps: 8, target_weight: 100 })),
    }],
  })),
})

/** The server: the later write stands. */
let held: Map<string, KeptDoc>
let page = true
let programs: Program[]
let person = 0
/** Each phone's own storage, as it is while another is in hand. */
let phones: Record<string, Record<string, string>>
let inHand = 'a'
let puts: jest.SpyInstance

const key = () => `lyftr_fit:${person}@http://box`
const signIn = async () => {
  useFitStore.setState({ owner: null, programs: {}, weeks: [], started: {}, left: {} })
  await loadFit()
  await syncFit()
}
const take = async (name: string) => {
  phones[inHand] = { [key()]: (await AsyncStorage.getItem(key())) ?? '' }
  await AsyncStorage.clear()
  inHand = name
  const kept = phones[name]?.[key()]
  if (kept) await AsyncStorage.setItem(key(), kept)
  await signIn()
}
const live = () => (useFitStore.getState().programs[5] ?? []).filter((c) => !c.ended)
const agree = (wish: object) => agreeWeek(5, previewWeek({
  program: numbered(programs[0]), wish, history: [], have: catalogue.map(bareExercise), gear: { weight_unit: 'lbs' }, today, roles, perWeek: 2, held: useFitStore.getState().programs[5],
}))

beforeEach(async () => {
  jest.restoreAllMocks()
  await AsyncStorage.clear()
  ;[held, page, programs, phones, inHand] = [new Map(), true, [plan()], {}, 'a']
  person += 1
  useServerStore.setState({ serverUrl: 'http://box' })
  useAuthStore.setState({ user: { id: person } as never, isAuthenticated: true })
  const answers = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T
  jest.spyOn(client.keptAPI, 'list').mockImplementation(async () => {
    if (!page) throw Object.assign(new Error('not found'), { response: { status: 404 } })
    return answers([...held.values()])
  })
  puts = jest.spyOn(client.keptAPI, 'put').mockImplementation(async (docs) => {
    if (!page) throw new Error('not found')
    for (const d of docs) if (d.edited_at! > (held.get(d.uid)?.edited_at ?? '')) held.set(d.uid, answers(d))
    return { ignored: [] }
  })
  jest.spyOn(client.programAPI, 'list').mockImplementation(async () => answers(programs) as never)
  jest.spyOn(client.exerciseAPI, 'list').mockImplementation(async () => answers(catalogue) as never)
  await signIn()
})

it('is the same week on a second phone, with a stand-in no program has', async () => {
  await agree({ place: [] })
  await syncFit()
  const [mine] = live()
  expect(mine.days[0].exercises[0].exercise.name).toBe('Pushups')
  await take('b')
  expect(live()).toHaveLength(1)
  const [theirs] = live()
  expect(theirs.days.map((d) => [d.id, d.covers, d.exercises.map((l) => [l.id, l.exercise.name, l.sets.map((s) => s.target_reps)])]))
    .toEqual(mine.days.map((d) => [d.id, d.covers, d.exercises.map((l) => [l.id, l.exercise.name, l.sets.map((s) => s.target_reps)])]))
  expect(useFitStore.getState().weeks).toEqual([weekStartOf(mine.to)])
  puts.mockClear()
  await syncFit()
  expect(puts).not.toHaveBeenCalled()
})

it('names everything by what lasts, so a restore into another server reads it', async () => {
  await agree({ minutes: 30 })
  await syncFit()
  expect(JSON.stringify([...held.values()].map((d) => d.body))).not.toMatch(/"(id|exercise_id|program_id)":/)
  programs = [{ ...plan(), id: 77, days: plan().days.map((d) => ({ ...d, id: d.id! + 700 })) }]
  await take('b')
  expect(useFitStore.getState().programs[77][0].days.map((d) => d.id)).toEqual([750, 751])
})

it('is undone on both, also by the phone whose clock is behind', async () => {
  await agree({ days: 1 })
  await syncFit()
  for (const d of held.values()) d.edited_at = '2999-01-01T00:00:00.000Z'
  await take('b')
  await undoWeek(5)
  await syncFit()
  expect(live()).toEqual([])
  await take('a')
  expect(live()).toEqual([])
})

it('keeps both when two phones change the week without a signal', async () => {
  page = false
  await agree({ days: 1 })
  await take('b')
  await agree({ minutes: 30 })
  page = true
  await syncFit()
  await take('a')
  await take('b')
  expect(live().map((c) => c.kind).sort()).toEqual([['days'], ['time']])
  expect(held.size).toBe(2)
})

it('stays on the phone with a server without the page, and is sent once it has it', async () => {
  page = false
  // That server gives no lasting ids either.
  programs = [numbered(plan())]
  await agree({ days: 1 })
  await syncFit()
  await signIn()
  expect(live()).toHaveLength(1)
  page = true
  programs = [plan()]
  await syncFit()
  expect(held.size).toBe(1)
  expect([...held.values()][0].body.days[0].covers).toEqual(['d-5-0', 'd-5-1'])
  await signIn()
  expect(puts).toHaveBeenCalledTimes(1)
})

it('sends a week kept before changes had a lasting id, once', async () => {
  await agree({ days: 1 })
  await syncFit()
  const kept = JSON.parse((await AsyncStorage.getItem(key()))!)
  delete kept.programs[5][0].uid
  await AsyncStorage.setItem(key(), JSON.stringify(kept))
  held.clear()
  await signIn()
  await signIn()
  expect(held.size).toBe(1)
})

it('counts the free weeks of a program that is gone', async () => {
  await agree({ days: 1 })
  await syncFit()
  programs = []
  await take('b')
  expect(useFitStore.getState()).toMatchObject({ programs: {}, weeks: [expect.any(String)] })
})

it('names the lifts of the week in a new language, stand-ins too, and tries again after no answer', async () => {
  await agree({ place: [] })
  const names = () => live()[0].days.flatMap((d) => d.exercises).map((l) => l.exercise.name)
  const get = jest.spyOn(client.exerciseAPI, 'get').mockRejectedValue(new Error('offline'))
  const view = await renderHook(() => useFitKept())
  await act(async () => { await i18n.changeLanguage('es') })
  await waitFor(() => expect(get).toHaveBeenCalled())
  expect(names()).toContain('Pushups')
  get.mockImplementation(async (id) => ({ ...catalogue[id - 1], name: `es ${id}` }))
  await view.unmount()
  await renderHook(() => useFitKept())
  await waitFor(() => expect(names()[0]).toBe('es 3'))
  expect(names().every((n) => n.startsWith('es '))).toBe(true)
  expect(live()[0].days[0].exercises[0].exercise).toMatchObject({ uid: undefined, lasting_uid: 'ex-3' })
  // In the right language there is nothing to ask for.
  get.mockClear()
  await signIn()
  await renderHook(() => useFitKept())
  await act(async () => {})
  expect(get).not.toHaveBeenCalled()
  await i18n.changeLanguage('en')
})

it('leaves the week with its server: not in the hosted account, and there again on the way back', async () => {
  await agree({ place: [] })
  await syncFit()
  const [mine] = live()
  puts.mockClear()
  // Changing between them signs out first.
  useAuthStore.setState({ user: null, isAuthenticated: false })
  useServerStore.setState({ serverUrl: 'http://hosted' })
  useAuthStore.setState({ user: { id: person + 1000 } as never, isAuthenticated: true })
  const box = held
  held = new Map()
  await loadFit()
  await syncFit()
  expect(live()).toEqual([])
  expect(useFitStore.getState().weeks).toEqual([])
  expect(puts).not.toHaveBeenCalled()
  expect(held.size).toBe(0)

  useAuthStore.setState({ user: null, isAuthenticated: false })
  held = box
  useServerStore.setState({ serverUrl: 'http://box' })
  useAuthStore.setState({ user: { id: person } as never, isAuthenticated: true })
  await loadFit()
  await syncFit()
  expect(live().map((c) => c.uid)).toEqual([mine.uid])
})
