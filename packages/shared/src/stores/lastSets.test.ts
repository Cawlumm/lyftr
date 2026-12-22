import { createMemoryStorage } from '../testing/memoryStorage'
import type { LyftrClient } from '../client'
import type { LastTime, SessionOwner } from '../types'
import { createLastSetsStore, LAST_SETS_KEY } from './lastSets'

const me: SessionOwner = { user_id: 1, server_url: 'https://one.example' }
const item = (weight: number, started_at = '2026-03-01T10:00:00Z', exercise_id = 1): LastTime =>
  ({ exercise_id, started_at, sets: [{ reps: 5, weight, duration: 0, distance: 0 }] })
const settle = () => new Promise<void>((r) => setTimeout(r, 0))

const setup = (storage = createMemoryStorage(), owner: () => SessionOwner | null = () => me) => {
  const lastSets = jest.fn<Promise<LastTime[]>, []>()
  const store = createLastSetsStore({ exerciseAPI: { lastSets } } as unknown as LyftrClient, storage, owner)
  const weight = (id = 1) => store.getState().last[id]?.sets[0].weight
  return { store, lastSets, storage, weight }
}

afterEach(() => jest.restoreAllMocks())

it('keeps the answer on the phone for a start with no signal', async () => {
  const first = setup()
  first.lastSets.mockResolvedValue([item(185)])
  await first.store.getState().sync()
  const second = setup(first.storage)
  second.lastSets.mockRejectedValue(new Error('offline'))
  await expect(second.store.getState().sync()).resolves.toBeUndefined()
  expect(second.weight()).toBe(185)
})

it('shows nothing of another account or server, and drops the copy at sign-out', async () => {
  const first = setup()
  first.lastSets.mockResolvedValue([item(185)])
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
  store.getState().learn({ started_at: '2026-03-05T10:00:00Z', exercises: [{ exercise_id: 1, sets: [{ reps: 5, weight: 200 }] }] })
  await settle()
  await store.getState().sync()
  expect(weight()).toBe(200)
  expect(await storage.get(LAST_SETS_KEY)).toContain('200')
})

it('reads once, waits after a failure, and reads again when the history changes', async () => {
  let now = 1_000_000_000
  jest.spyOn(Date, 'now').mockImplementation(() => now)
  const { store, lastSets, weight } = setup()
  lastSets.mockRejectedValueOnce(new Error('400')).mockResolvedValue([item(100)])
  await store.getState().sync()
  await store.getState().sync()
  expect(lastSets).toHaveBeenCalledTimes(1)
  now += 61_000
  await store.getState().sync()
  await store.getState().sync()
  expect(lastSets).toHaveBeenCalledTimes(2)
  // A deleted workout: the new answer replaces the old one.
  lastSets.mockResolvedValue([])
  store.getState().changed()
  await settle()
  expect(weight()).toBeUndefined()
})

it('does not take an answer that left before a change', async () => {
  const { store, lastSets, weight } = setup()
  let answer!: (v: LastTime[]) => void
  lastSets.mockReturnValueOnce(new Promise((r) => { answer = r })).mockResolvedValue([item(200)])
  const first = store.getState().sync()
  await settle()
  store.getState().changed()
  answer([item(100)])
  await first
  await settle()
  expect(weight()).toBe(200)
})
