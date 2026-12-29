import { createWorkoutOutbox, reconcileSessionWithOutbox, outboxBackoffMs, WORKOUT_OUTBOX_KEY, type WorkoutOutboxDeps } from './workoutOutbox'
import { createWorkoutSession } from './workoutSession'
import { createMemoryStorage } from '../testing/memoryStorage'
import type { OutboxEntry } from '../types'

const SERVER = 'https://lyftr.example'
const ok = (flag: boolean) => ({ ok: true as const, info: { name: 'Lyftr', version: '1', workout_client_id: flag } })
const answered = (status: number, data: unknown) => ({ response: { status, data } })
const coded = { error: 'Invalid workout', code: 'INVALID_WORKOUT' }

const entry = (id: string, startedAt: string, over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  kind: 'workout.create',
  client_id: id,
  user_id: 1,
  server_url: SERVER,
  payload: { client_id: id, name: id, duration: 1800, started_at: startedAt, tz_offset_minutes: -240, exercises: [] },
  session: { name: id, started_at: startedAt, exercises: [], client_id: id },
  queued_at: '2026-12-01T12:00:00Z',
  attempts: 0,
  state: 'pending',
  ...over,
})

function setup(over: Partial<WorkoutOutboxDeps> = {}, seed: Record<string, string> = {}) {
  const storage = createMemoryStorage(seed)
  const sent: Array<Record<string, any>> = []
  const deps: WorkoutOutboxDeps = {
    send: jest.fn(async (payload) => { sent.push(payload); return { id: sent.length } }),
    probe: jest.fn(async () => ok(true)),
    identity: () => ({ userId: 1, serverUrl: SERVER }),
    ...over,
  }
  const useStore = createWorkoutOutbox(storage, deps)
  const store = () => useStore.getState()
  const stored = async () => (JSON.parse((await storage.get(WORKOUT_OUTBOX_KEY)) ?? '[]') as OutboxEntry[]).map(e => e.client_id)
  return { storage, deps, sent, store, stored, useStore }
}

describe('workoutOutbox', () => {
  it('enqueue resolves only after the write', async () => {
    const { storage, store } = setup()
    const set = storage.set
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    storage.set = async (k, v) => { await gate; await set(k, v) }
    let resolved = false
    const p = store().enqueue(entry('a', '2026-12-01T10:00:00Z')).then(() => { resolved = true })
    await new Promise(r => setTimeout(r, 5))
    expect(resolved).toBe(false)
    expect(await storage.get(WORKOUT_OUTBOX_KEY)).toBeNull()
    release()
    await p
    expect(JSON.parse((await storage.get(WORKOUT_OUTBOX_KEY))!)).toHaveLength(1)
    expect(store().entries).toHaveLength(1)
  })

  it('enqueue rejects and changes nothing when the write fails', async () => {
    const { storage, store } = setup()
    storage.set = async () => { throw new Error('disk full') }
    await expect(store().enqueue(entry('a', '2026-12-01T10:00:00Z'))).rejects.toThrow('disk full')
    expect(store().entries).toEqual([])
  })

  it('hydrate drops one unreadable entry and keeps the rest', async () => {
    const good = entry('good', '2026-12-01T10:00:00Z')
    const { store, stored } = setup({}, {
      [WORKOUT_OUTBOX_KEY]: JSON.stringify([{ kind: 'workout.create', client_id: 'bad' }, 'junk', null, good, { ...good, session: { name: 'x', exercises: null } }]),
    })
    await store().hydrate()
    expect(store().entries.map(e => e.client_id)).toEqual(['good'])
    expect(store().isHydrated).toBe(true)
    expect(await stored()).toEqual(['good'])
  })

  it('hydrate survives garbage that is not an array', async () => {
    const { store } = setup({}, { [WORKOUT_OUTBOX_KEY]: '{{{not json' })
    await store().hydrate()
    expect(store().entries).toEqual([])
  })

  it('writes are read-modify-write: another tab\'s removal is not resurrected', async () => {
    const { storage, store, stored } = setup()
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-01T11:00:00Z'))
    await storage.set(WORKOUT_OUTBOX_KEY, JSON.stringify([entry('b', '2026-12-01T11:00:00Z')])) // tab two removed a
    await store().enqueue(entry('c', '2026-12-01T12:00:00Z'))
    expect(await stored()).toEqual(['b', 'c'])
  })

  it('flush sends the oldest start first', async () => {
    const { store, sent } = setup()
    await store().enqueue(entry('late', '2026-12-03T10:00:00Z'))
    await store().enqueue(entry('early', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('mid', '2026-12-02T10:00:00Z'))
    const r = await store().flush()
    expect(sent.map(p => p.client_id)).toEqual(['early', 'mid', 'late'])
    expect(r).toEqual({ sent: 3, rejected: 0, stopped: null })
  })

  it('flush is single-flight', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const { store, deps } = setup({ send: jest.fn(async () => { await gate; return { id: 1 } }) })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    const one = store().flush()
    const two = store().flush()
    expect(two).toBe(one)
    await new Promise(r => setTimeout(r, 5))
    release()
    await one
    expect(deps.send).toHaveBeenCalledTimes(1)
    await store().flush()
    expect(deps.send).toHaveBeenCalledTimes(1)
  })

  it('an attempt in flight is shared with a flush, not sent twice', async () => {
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const { store, deps } = setup({ send: jest.fn(async () => { await gate; return { id: 1 } }) })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    const finish = store().attempt('a')
    await new Promise(r => setTimeout(r, 5))
    const flush = store().flush()
    await new Promise(r => setTimeout(r, 5))
    release()
    await Promise.all([finish, flush])
    expect(deps.send).toHaveBeenCalledTimes(1)
  })

  it('silence keeps the entry, stops the flush and counts the attempt', async () => {
    const send = jest.fn(async () => { throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }) })
    const { store, stored } = setup({ send })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-02T10:00:00Z'))
    const r = await store().flush()
    expect(r.stopped).toBe('retry')
    expect(send).toHaveBeenCalledTimes(1)
    expect(await stored()).toEqual(['a', 'b'])
    expect(store().entries.find(e => e.client_id === 'a')).toMatchObject({ attempts: 1, state: 'pending' })
  })

  it('a proxy 502 keeps the entry', async () => {
    const { store } = setup({ send: jest.fn(async () => { throw answered(502, '<html>') }) })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    expect((await store().flush()).stopped).toBe('retry')
    expect(store().entries).toHaveLength(1)
  })

  it('401 keeps the entry and stops, without touching tokens or signing out', async () => {
    const send = jest.fn(async () => { throw answered(401, { error: 'expired', code: 'TOKEN_EXPIRED' }) })
    const { store, storage } = setup({ send }, { access_token: 't', refresh_token: 'r' })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-02T10:00:00Z'))
    expect((await store().flush()).stopped).toBe('auth')
    expect(send).toHaveBeenCalledTimes(1)
    expect(store().entries).toHaveLength(2)
    expect(await storage.get('access_token')).toBe('t')
    expect(await storage.get('refresh_token')).toBe('r')
  })

  it('a workout deleted on the server leaves the outbox, and the flush goes on', async () => {
    const send = jest.fn(async (p: Record<string, any>) => {
      if (p.client_id === 'a') throw answered(410, { error: 'That workout was deleted.', code: 'WORKOUT_DELETED' })
      return { id: 2 }
    })
    const { store, stored } = setup({ send })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-02T10:00:00Z'))
    expect(await store().flush()).toEqual({ sent: 1, rejected: 0, stopped: null })
    expect(await stored()).toEqual([])
    expect(store().entries).toHaveLength(0)
  })

  it('a rejection keeps the entry, marks it, and the flush goes on', async () => {
    const send = jest.fn(async (p: Record<string, any>) => {
      if (p.client_id === 'a') throw answered(422, coded)
      return { id: 2 }
    })
    const { store, stored } = setup({ send })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-02T10:00:00Z'))
    const r = await store().flush()
    expect(r).toEqual({ sent: 1, rejected: 1, stopped: null })
    expect(await stored()).toEqual(['a'])
    expect(store().entries[0]).toMatchObject({ state: 'rejected', last_error: 'Invalid workout' })
    await store().flush()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('success removes the entry', async () => {
    const { store, stored } = setup()
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    const r = await store().attempt('a')
    expect(r.outcome).toBe('sent')
    expect(await stored()).toEqual([])
    expect(store().entries).toEqual([])
  })

  it('another user\'s or server\'s entries are not sent', async () => {
    const { store, sent } = setup()
    await store().enqueue(entry('mine', '2026-12-02T10:00:00Z'))
    await store().enqueue(entry('other-user', '2026-12-01T10:00:00Z', { user_id: 2 }))
    await store().enqueue(entry('other-server', '2026-12-01T10:00:00Z', { server_url: 'https://elsewhere.example' }))
    await store().flush()
    expect(sent.map(p => p.client_id)).toEqual(['mine'])
    expect(store().entries.map(e => e.client_id).sort()).toEqual(['other-server', 'other-user'])
  })

  it('signed out sends nothing and does not even probe', async () => {
    const { store, deps } = setup({ identity: () => ({ userId: null, serverUrl: SERVER }) })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    expect((await store().flush()).stopped).toBe('signed-out')
    expect(deps.probe).not.toHaveBeenCalled()
  })

  it('an unreachable server keeps everything and spends no attempt', async () => {
    const { store, deps } = setup({ probe: jest.fn(async () => ({ ok: false as const })) })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    expect((await store().flush()).stopped).toBe('unreachable')
    expect(deps.send).not.toHaveBeenCalled()
    expect(store().entries[0].attempts).toBe(0)
  })

  it('replay sends the frozen duration and offset', async () => {
    const { store, sent } = setup()
    const e = entry('a', '2026-07-01T23:00:00Z')
    await store().enqueue(e)
    await store().flush()
    expect(sent[0]).toEqual(e.payload)
    expect(sent[0].duration).toBe(1800)
    expect(sent[0].tz_offset_minutes).toBe(-240)
  })

  describe('an old server', () => {
    const old = { probe: jest.fn(async () => ok(false)) }

    it('gets one automatic send, then waits for the person', async () => {
      const send = jest.fn(async () => { throw answered(502, '<html>') })
      const { store } = setup({ ...old, send })
      await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
      await store().flush()
      expect(send).toHaveBeenCalledTimes(1)
      await store().flush()
      expect(send).toHaveBeenCalledTimes(1)
      await store().flush({ manual: true })
      expect(send).toHaveBeenCalledTimes(2)
    })

    it('an entry the app never tried is still sent automatically', async () => {
      const { store, sent } = setup(old)
      await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
      await store().flush()
      expect(sent).toHaveLength(1)
    })

    it('an old entry does not hold back a fresh one behind it', async () => {
      const { store, sent } = setup(old)
      await store().enqueue(entry('tried', '2026-12-01T10:00:00Z', { attempts: 1 }))
      await store().enqueue(entry('fresh', '2026-12-02T10:00:00Z'))
      await store().flush()
      expect(sent.map(p => p.client_id)).toEqual(['fresh'])
    })
  })

  it('a 200 that is not a workout keeps the entry', async () => {
    for (const body of ['<html>Sign in to the wifi</html>', '', {}, { id: 'x' }, null]) {
      const { store } = setup({ send: jest.fn(async () => body) })
      await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
      const r = await store().attempt('a')
      expect(r.outcome).toBe('retry')
      expect(store().entries.map(e => e.client_id)).toEqual(['a'])
    }
  })

  it('refuses to send once the account or server is no longer the entry\'s, and spends no attempt', async () => {
    let who = { userId: 1 as number | null, serverUrl: SERVER }
    const { store, deps } = setup({ identity: () => who })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    who = { userId: 2, serverUrl: SERVER }
    expect((await store().attempt('a')).outcome).toBe('retry')
    who = { userId: 1, serverUrl: 'https://elsewhere.example' }
    expect((await store().attempt('a')).outcome).toBe('retry')
    who = { userId: null, serverUrl: SERVER }
    expect((await store().attempt('a')).outcome).toBe('retry')
    expect(deps.send).not.toHaveBeenCalled()
    expect(store().entries[0].attempts).toBe(0)
  })

  it('a flush whose identity changes mid-run stops sending the rest', async () => {
    let who = { userId: 1 as number | null, serverUrl: SERVER }
    const send = jest.fn(async () => { who = { userId: 2, serverUrl: SERVER }; return { id: 1 } })
    const { store } = setup({ send, identity: () => who })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-02T10:00:00Z'))
    await store().flush()
    expect(send).toHaveBeenCalledTimes(1)
    expect(store().entries.map(e => e.client_id)).toEqual(['b'])
  })

  it('hydrate cannot overwrite an enqueue that lands during it', async () => {
    const good = entry('old', '2026-12-01T10:00:00Z')
    const { storage, store, stored } = setup({}, { [WORKOUT_OUTBOX_KEY]: JSON.stringify([good, 'junk']) })
    const get = storage.get
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    storage.get = async (k) => { const v = await get(k); await gate; return v }
    const hydrating = store().hydrate()
    const enqueued = store().enqueue(entry('new', '2026-12-02T10:00:00Z'))
    release()
    await Promise.all([hydrating, enqueued])
    expect(await stored()).toEqual(['old', 'new'])
    expect(store().entries.map(e => e.client_id).sort()).toEqual(['new', 'old'])
    expect(store().isHydrated).toBe(true)
  })

  it('enqueueing an id again keeps the attempts already spent', async () => {
    const send = jest.fn(async () => { throw answered(502, '<html>') })
    const { store } = setup({ probe: jest.fn(async () => ok(false)), send })
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().attempt('a')
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    expect(store().entries[0].attempts).toBe(1)
    await store().flush()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('removeForUser drops only that account\'s entries', async () => {
    const { store, stored } = setup()
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('b', '2026-12-01T10:00:00Z', { user_id: 2 }))
    await store().removeForUser({ user_id: 1, server_url: entry('x', '').server_url })
    expect(await stored()).toEqual(['b'])
  })

  it('removeForUser leaves the phone\'s person, who has the same id as a server\'s first account', async () => {
    const { store, stored } = setup()
    await store().enqueue(entry('a', '2026-12-01T10:00:00Z'))
    await store().enqueue(entry('p', '2026-12-01T10:00:00Z', { server_url: 'phone' }))
    await store().removeForUser({ user_id: 1, server_url: entry('x', '').server_url })
    expect(await stored()).toEqual(['p'])
  })

  it('backoff climbs 15s to a 5 minute cap, spread by jitter', () => {
    const mid = () => 0.5
    expect([0, 1, 2, 3, 4, 5, 9].map(n => outboxBackoffMs(n, mid))).toEqual([15000, 30000, 60000, 120000, 240000, 300000, 300000])
    expect(outboxBackoffMs(0, () => 0)).toBe(12000)
    expect(outboxBackoffMs(0, () => 1)).toBe(18000)
  })
})

describe('reconcileSessionWithOutbox', () => {
  it('a session already in the outbox is dropped at hydrate', async () => {
    const e = entry('dup', '2026-12-01T10:00:00Z')
    const storage = createMemoryStorage()
    const sessions = createWorkoutSession(storage)
    sessions.getState().startSession('Push', [])
    const id = sessions.getState().session!.client_id!
    const { useStore } = setup({}, { [WORKOUT_OUTBOX_KEY]: JSON.stringify([{ ...e, client_id: id }]) })
    await useStore.getState().hydrate()
    expect(reconcileSessionWithOutbox(sessions, useStore)).toBe(true)
    expect(sessions.getState().session).toBeNull()
  })

  it('leaves a session the outbox does not hold', async () => {
    const sessions = createWorkoutSession(createMemoryStorage())
    sessions.getState().startSession('Push', [])
    const { useStore } = setup({}, { [WORKOUT_OUTBOX_KEY]: JSON.stringify([entry('other', '2026-12-01T10:00:00Z')]) })
    await useStore.getState().hydrate()
    expect(reconcileSessionWithOutbox(sessions, useStore)).toBe(false)
    expect(sessions.getState().session).not.toBeNull()
  })
})
