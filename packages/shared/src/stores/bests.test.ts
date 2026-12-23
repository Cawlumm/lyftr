import { createClient } from '../client'
import { i18n } from '../i18n'
import type { StorageAdapter } from '../storage'
import type { ExerciseBests, SessionOwner } from '../types'
import { BESTS_KEY, createBestsStore } from './bests'

const memory = () => {
  const held = new Map<string, string>()
  const storage: StorageAdapter = {
    get: async (k) => held.get(k) ?? null,
    set: async (k, v) => { held.set(k, v) },
    remove: async (k) => { held.delete(k) },
  }
  return { held, storage }
}
const me: SessionOwner = { user_id: 1, server_url: 'https://one' }
const lift = { exercise_id: 3, name: 'Bench', equipment: 'barbell', bodyweight: false, best_set: null, heaviest: 100, sets_4: 1, sets_12: 1, sets_52: 1 } as ExerciseBests
const answer = (user_id = 1) => ({ user_id, date: '2026-12-22', exercises: [lift] })
const flush = () => new Promise((r) => setTimeout(r, 0))

function setup(kept = memory(), owner: () => SessionOwner | null = () => me) {
  const client = createClient(kept.storage, { getBaseUrl: () => 'https://one' } as never)
  const read = jest.spyOn(client.statsAPI, 'bests').mockResolvedValue(answer())
  return { ...kept, read, store: createBestsStore(client, kept.storage, owner) }
}

describe('bests store', () => {
  it('keeps the answer and shows it on the next start with no signal', async () => {
    const first = setup()
    await first.store.getState().sync()
    await flush()
    expect(first.store.getState().bests).toEqual([lift])

    const next = setup(first)
    next.read.mockRejectedValue(new Error('offline'))
    await next.store.getState().sync()
    expect(next.store.getState().bests).toEqual([lift])
  })

  it('asks once for a while, and again when workouts changed', async () => {
    const { store, read } = setup()
    await store.getState().sync()
    await store.getState().sync()
    expect(read).toHaveBeenCalledTimes(1)
    store.getState().changed()
    await flush()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('asks again in another language, whose names it does not hold', async () => {
    const { store, read } = setup()
    await store.getState().sync()
    await i18n.changeLanguage('es')
    try {
      await store.getState().sync()
      expect(read).toHaveBeenCalledTimes(2)
      await store.getState().sync()
      expect(read).toHaveBeenCalledTimes(2)
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('takes nobody else\'s answer or copy', async () => {
    const other = setup()
    other.read.mockResolvedValue(answer(2))
    await other.store.getState().sync()
    expect(other.store.getState().bests).toBeNull()

    const mine = setup()
    await mine.store.getState().sync()
    await flush()
    const theirs = setup(mine, () => ({ user_id: 1, server_url: 'https://two' }))
    theirs.read.mockRejectedValue(new Error('offline'))
    await theirs.store.getState().sync()
    expect(theirs.store.getState().bests).toBeNull()
  })

  it('goes at sign-out, the kept copy with it', async () => {
    const { store, held } = setup()
    await store.getState().sync()
    store.getState().forget()
    await flush()
    expect(store.getState().bests).toBeNull()
    expect(held.has(BESTS_KEY)).toBe(false)
  })
})
