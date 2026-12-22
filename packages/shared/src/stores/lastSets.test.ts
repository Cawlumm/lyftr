import { createMemoryStorage } from '../testing/memoryStorage'
import type { LyftrClient } from '../client'
import type { LastSetsAnswer, LastTime, SessionOwner } from '../types'
import { createLastSetsStore, LAST_SETS_KEY } from './lastSets'

const me: SessionOwner = { user_id: 1, server_url: 'https://one.example' }
const item = (weight: number, started_at = '2026-03-01T10:00:00Z', exercise_id = 1): LastTime =>
  ({ exercise_id, started_at, sets: [{ reps: 5, weight, duration: 0, distance: 0 }] })
const settle = () => new Promise<void>((r) => setTimeout(r, 0))

const answer = (exercises: LastTime[], user_id = 1): LastSetsAnswer => ({ user_id, exercises })
const sent = (weight: number) => ({ started_at: '2026-03-05T10:00:00Z', exercises: [{ exercise_id: 1, sets: [{ reps: 5, weight }] }] })
const setup = (storage = createMemoryStorage(), owner: () => SessionOwner | null = () => me, onFirstCopy?: () => void) => {
  const lastSets = jest.fn<Promise<LastSetsAnswer>, []>()
  const store = createLastSetsStore({ exerciseAPI: { lastSets } } as unknown as LyftrClient, storage, owner, onFirstCopy)
  const weight = (id = 1) => store.getState().last[id]?.sets[0].weight
  return { store, lastSets, storage, weight }
}

afterEach(() => jest.restoreAllMocks())

it('keeps the answer on the phone for a start with no signal', async () => {
  const first = setup()
  first.lastSets.mockResolvedValue(answer([item(185)]))
  await first.store.getState().sync()
  const second = setup(first.storage)
  second.lastSets.mockRejectedValue(new Error('offline'))
  await expect(second.store.getState().sync()).resolves.toBeUndefined()
  expect(second.weight()).toBe(185)
})

it('shows nothing of another account or server, and drops the copy at sign-out', async () => {
  const first = setup()
  first.lastSets.mockResolvedValue(answer([item(185)]))
  await first.store.getState().sync()
  const other = setup(first.storage, () => ({ ...me, user_id: 2 }))
  other.lastSets.mockRejectedValue(new Error('offline'))
  await other.store.getState().sync()
  expect(other.weight()).toBeUndefined()
  first.store.getState().forget()
  await settle()
  expect(await first.storage.get(LAST_SETS_KEY)).toBeNull()
})

it('learns a sent workout, also when the next read fails', async () => {
  const { store, lastSets, weight, storage } = setup()
  lastSets.mockRejectedValue(new Error('offline'))
  store.getState().learn(sent(200), me)
  await settle()
  await store.getState().sync()
  expect(weight()).toBe(200)
  expect(await storage.get(LAST_SETS_KEY)).toContain('200')
})

it('reads once, waits after a failure, and reads again when the history changes', async () => {
  let now = 1_000_000_000
  jest.spyOn(Date, 'now').mockImplementation(() => now)
  const { store, lastSets, weight } = setup()
  lastSets.mockRejectedValueOnce(new Error('400')).mockResolvedValue(answer([item(100)]))
  await store.getState().sync()
  await store.getState().sync()
  expect(lastSets).toHaveBeenCalledTimes(1)
  now += 61_000
  await store.getState().sync()
  await store.getState().sync()
  expect(lastSets).toHaveBeenCalledTimes(2)
  // A deleted workout: the new answer replaces the old one.
  lastSets.mockResolvedValue(answer([]))
  store.getState().changed()
  await settle()
  expect(weight()).toBeUndefined()
})

it('does not take an answer that left before a change', async () => {
  const { store, lastSets, weight } = setup()
  let land!: (v: LastSetsAnswer) => void
  lastSets.mockReturnValueOnce(new Promise((r) => { land = r })).mockResolvedValue(answer([item(200)]))
  const first = store.getState().sync()
  await settle()
  store.getState().changed()
  land(answer([item(100)]))
  await first
  await settle()
  expect(weight()).toBe(200)
})

it('refuses a workout sent as another account or to another server', async () => {
  for (const from of [{ ...me, user_id: 2 }, { ...me, server_url: 'https://two.example' }, null]) {
    const { store, weight } = setup()
    store.getState().learn(sent(200), from)
    await settle()
    expect(weight()).toBeUndefined()
  }
})

it('refuses an answer that says it is another account\'s', async () => {
  const { store, lastSets, weight, storage } = setup()
  lastSets.mockResolvedValue(answer([item(300)], 2))
  await store.getState().sync()
  expect(weight()).toBeUndefined()
  expect(await storage.get(LAST_SETS_KEY)).toBeNull()
})

it('drops what came from an edited or deleted workout at once, and keeps it dropped', async () => {
  const first = setup()
  first.lastSets.mockResolvedValue(answer([{ ...item(185), workout_id: 7 }, { ...item(90, undefined, 2), workout_id: 8 }]))
  await first.store.getState().sync()
  // After a restart with no signal: the copy is still only on the phone when the change comes.
  const second = setup(first.storage)
  second.lastSets.mockRejectedValue(new Error('offline'))
  second.store.getState().changed(7)
  await settle()
  await settle()
  expect([second.weight(1), second.weight(2)]).toEqual([undefined, 90])
  const third = setup(first.storage)
  third.lastSets.mockRejectedValue(new Error('offline'))
  await third.store.getState().sync()
  expect([third.weight(1), third.weight(2)]).toEqual([undefined, 90])
})

it('says once when the first copy arrives, and not over a kept one', async () => {
  const heard = jest.fn()
  const first = setup(createMemoryStorage(), undefined, heard)
  first.lastSets.mockResolvedValue(answer([item(185)]))
  await first.store.getState().sync()
  first.store.getState().changed()
  await settle()
  expect(heard).toHaveBeenCalledTimes(1)
  const again = jest.fn()
  const second = setup(first.storage, undefined, again)
  second.lastSets.mockResolvedValue(answer([item(185)]))
  await second.store.getState().sync()
  expect(again).not.toHaveBeenCalled()
})

it('says whether a missing exercise was never done: not before an answer, nor after an edit until the next', async () => {
  const { store, lastSets } = setup()
  lastSets.mockRejectedValue(new Error('offline'))
  await store.getState().sync()
  expect(store.getState().known).toBe(false)

  const answered = setup()
  answered.lastSets.mockResolvedValueOnce(answer([])).mockRejectedValue(new Error('offline'))
  await answered.store.getState().sync()
  expect(answered.store.getState().known).toBe(true)
  answered.store.getState().changed(7)
  await settle()
  expect(answered.store.getState().known).toBe(false)
})
