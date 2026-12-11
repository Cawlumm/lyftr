import { createLogOutbox, LOG_OUTBOX_KEY, type LogOutboxDeps } from './logOutbox'
import { createWorkoutOutbox, WORKOUT_OUTBOX_KEY } from './workoutOutbox'
import { createMemoryStorage } from '../testing/memoryStorage'
import type { LogOutboxEntry } from '../types'

const SERVER = 'https://lyftr.example'
const info = (flags: Record<string, boolean>) => ({ ok: true as const, info: { name: 'Lyftr', version: '1', ...flags } })
const answered = (status: number, data: unknown) => ({ response: { status, data } })

const weight = (id: string, day: string, over: Partial<LogOutboxEntry> = {}): LogOutboxEntry => ({
  kind: 'weight.log', client_id: id, user_id: 1, server_url: SERVER,
  payload: { weight: 180, logged_at: `${day}T12:00:00Z`, logged_on: day, client_id: id },
  queued_at: '2026-12-01T12:00:00Z', attempts: 0, state: 'pending', ...over,
} as LogOutboxEntry)

const food = (id: string, day = '2026-12-01', over: Partial<LogOutboxEntry> = {}): LogOutboxEntry => ({
  kind: 'food.log', client_id: id, user_id: 1, server_url: SERVER,
  payload: { name: 'Oats', meal: 'breakfast', calories: 300, logged_at: `${day}T12:00:00Z`, logged_on: day, client_id: id },
  queued_at: '2026-12-01T12:00:00Z', attempts: 0, state: 'pending', ...over,
} as LogOutboxEntry)

function setup(flags: Record<string, boolean>, over: Partial<LogOutboxDeps> = {}, seed: Record<string, string> = {}) {
  const storage = createMemoryStorage(seed)
  const deps: LogOutboxDeps = {
    send: jest.fn(async (e) => ({ id: 1, client_id: e.client_id })),
    probe: jest.fn(async () => info(flags)),
    identity: () => ({ userId: 1, serverUrl: SERVER }),
    ...over,
  }
  const useStore = createLogOutbox(storage, deps)
  const store = () => useStore.getState()
  const stored = async () => (JSON.parse((await storage.get(LOG_OUTBOX_KEY)) ?? '[]') as LogOutboxEntry[]).map(e => e.client_id)
  return { storage, deps, store, stored }
}

describe('logOutbox', () => {
  it('an unknown kind in one queue never touches the other key', async () => {
    const workout = { kind: 'workout.create', client_id: 'w' }
    const seed = {
      [WORKOUT_OUTBOX_KEY]: JSON.stringify([workout, food('f')]),
      [LOG_OUTBOX_KEY]: JSON.stringify([weight('a', '2026-12-01'), workout, { kind: 'other', client_id: 'x' }]),
    }
    const { storage, store } = setup({}, {}, seed)
    await store().hydrate()
    expect(store().entries.map(e => e.client_id)).toEqual(['a'])
    expect(JSON.parse((await storage.get(LOG_OUTBOX_KEY))!).map((e: any) => e.client_id)).toEqual(['a'])
    expect(await storage.get(WORKOUT_OUTBOX_KEY)).toBe(seed[WORKOUT_OUTBOX_KEY])

    const workouts = createWorkoutOutbox(storage, { send: jest.fn(), probe: jest.fn(), identity: () => ({ userId: 1, serverUrl: SERVER }) })
    await workouts.getState().hydrate()
    expect(workouts.getState().entries).toEqual([])
    expect(JSON.parse((await storage.get(LOG_OUTBOX_KEY))!)).toHaveLength(1)
  })

  it('an entry whose payload client_id differs from its own is unreadable', async () => {
    const bad = weight('a', '2026-12-01')
    const seed = { [LOG_OUTBOX_KEY]: JSON.stringify([{ ...bad, payload: { ...bad.payload, client_id: 'other' } }, { ...food('f'), payload: { ...food('f').payload, client_id: 'x' } }, weight('ok', '2026-12-02')]) }
    const { store } = setup({}, {}, seed)
    await store().hydrate()
    expect(store().entries.map(e => e.client_id)).toEqual(['ok'])
  })

  it('a weight for a day already pending replaces it', async () => {
    const { store, stored } = setup({})
    await store().enqueue(weight('a', '2026-12-01'))
    await store().enqueue(weight('b', '2026-12-02'))
    await store().enqueue(weight('c', '2026-12-01'))
    expect(await stored()).toEqual(['b', 'c'])
  })

  it('a rejected weight is not replaced, and food is never replaced', async () => {
    const { store, stored } = setup({})
    await store().enqueue(weight('a', '2026-12-01', { state: 'rejected' }))
    await store().enqueue(weight('b', '2026-12-01'))
    await store().enqueue(food('f1'))
    await store().enqueue(food('f2'))
    expect(await stored()).toEqual(['a', 'b', 'f1', 'f2'])
  })

  it('food on an old server gets one automatic send', async () => {
    const send = jest.fn(async () => { throw new Error('Network Error') })
    const { store } = setup({ log_client_id: false }, { send })
    await store().enqueue(food('f'))
    await store().flush()
    await store().flush()
    expect(send).toHaveBeenCalledTimes(1)
    await store().flush({ manual: true })
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('food on an idempotent server keeps retrying', async () => {
    const send = jest.fn(async () => { throw new Error('Network Error') })
    const { store } = setup({ log_client_id: true }, { send })
    await store().enqueue(food('f'))
    await store().flush()
    await store().flush()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('weight on an old server keeps retrying', async () => {
    const send = jest.fn(async () => { throw new Error('Network Error') })
    const { store } = setup({ log_client_id: false }, { send })
    await store().enqueue(weight('w', '2026-12-01'))
    await store().flush()
    await store().flush()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a coded 410 removes the entry', async () => {
    const send = jest.fn(async () => { throw answered(410, { error: 'That entry was deleted.', code: 'ENTRY_DELETED' }) })
    const { store, stored } = setup({ log_client_id: true }, { send })
    await store().enqueue(food('f'))
    const r = await store().attempt('f')
    expect(r.outcome).toBe('gone')
    expect(await stored()).toEqual([])
  })

  it('a refusal marks the entry rejected and a sent one is removed', async () => {
    const send = jest.fn()
      .mockRejectedValueOnce(answered(400, { error: 'Bad weight', code: 'INVALID_WEIGHT' }))
      .mockResolvedValueOnce({ id: 9 })
    const { store, stored } = setup({}, { send })
    await store().enqueue(weight('a', '2026-12-01'))
    await store().enqueue(food('f'))
    const first = await store().attempt('a')
    expect(first.outcome).toBe('rejected')
    expect(store().entries.find(e => e.client_id === 'a')).toMatchObject({ state: 'rejected', last_error: 'Bad weight' })
    const second = await store().attempt('f')
    expect(second).toMatchObject({ outcome: 'sent', result: { id: 9 } })
    expect(await stored()).toEqual(['a'])
  })

  it('a lapsed plan leaves the entry pending and stops the pass', async () => {
    const send = jest.fn()
      .mockRejectedValueOnce(answered(402, { error: 'Your plan has ended.', code: 'SUBSCRIPTION_REQUIRED' }))
      .mockResolvedValue({ id: 1 })
    const { store, stored } = setup({ log_client_id: true }, { send })
    await store().enqueue(food('f1', '2026-12-01', { queued_at: '2026-12-01T12:00:00Z' }))
    await store().enqueue(food('f2', '2026-12-02', { queued_at: '2026-12-02T12:00:00Z' }))

    const first = await store().flush()
    expect(first).toEqual({ sent: 0, rejected: 0, stopped: 'lapsed' })
    expect(send).toHaveBeenCalledTimes(1)
    expect(store().entries.map(e => e.state)).toEqual(['pending', 'pending'])
    expect(store().entries.find(e => e.client_id === 'f1')?.last_error).toBe('Your plan has ended.')
    expect(await stored()).toEqual(['f1', 'f2'])

    const second = await store().flush()
    expect(second).toEqual({ sent: 2, rejected: 0, stopped: null })
    expect(await stored()).toEqual([])
  })

  it('uploads oldest first', async () => {
    const order: string[] = []
    const send = jest.fn(async (e: LogOutboxEntry) => { order.push(e.client_id); return { id: 1 } })
    const { store } = setup({ log_client_id: true }, { send })
    await store().enqueue(food('new', '2026-12-03'))
    await store().enqueue(food('old', '2026-12-01'))
    await store().flush()
    expect(order).toEqual(['old', 'new'])
  })
})
