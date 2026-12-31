// The settings kept on the phone, and onboarding finished without a network (#379).
import { createSettingsStore, unitKnown } from './settings'
import { createMemoryStorage } from '../testing/memoryStorage'
import type { LyftrClient } from '../client'
import type { SessionOwner, UserSettings } from '../types'

const COPY = 'lyftr_settings_copy'
const PENDING = 'lyftr_onboarding_pending:1@https://a'
const ada: SessionOwner = { user_id: 1, server_url: 'https://a' }
const bo: SessionOwner = { user_id: 2, server_url: 'https://a' }

const row = (over: Partial<UserSettings> = {}): UserSettings => ({
  user_id: 1, weight_unit: 'lbs', calorie_target: 2000, protein_target: 150, carb_target: 250,
  fat_target: 65, timezone: 'UTC', onboarded_at: '2026-01-01T00:00:00Z', ...over,
})

const flush = () => new Promise((r) => setTimeout(r, 0))
const refusal = (status: number, code?: string) =>
  Object.assign(new Error('x'), { response: { status, data: code ? { error: 'no', code } : '<html>' } })

// Every request is handed to the test, to answer or lose in the order it wants.
function server() {
  const reads: { ok: (s: UserSettings) => Promise<void>; fail: (e?: unknown) => Promise<void> }[] = []
  const saves: { patch: Record<string, unknown>; ok: (s?: Partial<UserSettings>) => Promise<void>; fail: (e?: unknown) => Promise<void> }[] = []
  let held = row()
  const client = {
    userAPI: {
      getSettings: () => new Promise<UserSettings>((resolve, reject) => {
        reads.push({
          ok: async (s) => { held = s; resolve(s); await flush() },
          fail: async (e = new Error('timeout')) => { reject(e); await flush() },
        })
      }),
      updateSettings: (patch: Record<string, unknown>) => new Promise<UserSettings>((resolve, reject) => {
        saves.push({
          patch,
          ok: async (s) => {
            const { onboarding_done, ...fields } = patch
            held = { ...held, ...fields, ...(onboarding_done ? { onboarded_at: '2026-02-02T00:00:00Z' } : {}), ...s } as UserSettings
            resolve(held)
            await flush()
          },
          fail: async (e = new Error('timeout')) => { reject(e); await flush() },
        })
      }),
    },
  } as unknown as LyftrClient
  return { client, reads, saves }
}

function setup(storage = createMemoryStorage(), who: () => SessionOwner | null = () => ada) {
  const api = server()
  const store = createSettingsStore(api.client, storage, undefined, who)
  return { ...api, store, storage }
}

const kept = async (storage: ReturnType<typeof createMemoryStorage>, key: string) => JSON.parse((await storage.get(key)) ?? 'null')
const slot = (o: SessionOwner) => `${o.user_id}@${o.server_url}`
const copy = async (storage: ReturnType<typeof createMemoryStorage>, o: SessionOwner = ada) => (await kept(storage, COPY))[slot(o)]
const put = (storage: ReturnType<typeof createMemoryStorage>, settings: object, o: SessionOwner = ada) =>
  storage.set(COPY, JSON.stringify({ [slot(o)]: { owner: o, settings } }))

// A phone where ada's settings have been read once.
async function used(over: Partial<UserSettings> = {}) {
  const first = setup()
  void first.store.getState().fetch()
  await flush()
  await first.reads[0].ok(row(over))
  await flush()
  return first.storage
}

describe('settings kept on the phone', () => {
  it('a read is kept with its owner, and the next start stands on it without waiting for the server', async () => {
    const storage = await used({ weight_unit: 'kg', calorie_target: 3100 })
    expect((await copy(storage)).owner).toEqual(ada)
    const { store, reads } = setup(storage)
    await store.getState().fetch()
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
    expect(store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 3100 })
    await flush()
    // The real read runs behind, once, and corrects it.
    void store.getState().fetch()
    await flush()
    expect(reads).toHaveLength(1)
    await reads[0].ok(row({ weight_unit: 'lbs', calorie_target: 2900 }))
    expect(store.getState().settings).toMatchObject({ weight_unit: 'lbs', calorie_target: 2900 })
    await store.getState().fetch()
    await store.getState().sync()
    expect(reads).toHaveLength(1)
  })

  it('a failed read on a good copy is not loadFailed, and is tried again until one succeeds', async () => {
    const storage = await used({ weight_unit: 'kg' })
    const { store, reads } = setup(storage)
    await store.getState().fetch()
    await flush()
    await reads[0].fail()
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
    expect(store.getState().settings.weight_unit).toBe('kg')
    // The app coming back to the front, or the server being reached.
    void store.getState().sync()
    void store.getState().sync()
    void store.getState().fetch()
    await flush()
    expect(reads).toHaveLength(2)
    await reads[1].ok(row({ weight_unit: 'kg' }))
    await store.getState().sync()
    expect(reads).toHaveLength(2)
  })

  it('a failed read with nothing kept is loadFailed, and sync tries it again', async () => {
    const { store, reads } = setup()
    void store.getState().fetch()
    await flush()
    await reads[0].fail()
    expect(store.getState().loadFailed).toBe(true)
    expect(unitKnown(store.getState())).toBe(false)
    void store.getState().sync()
    await flush()
    expect(reads).toHaveLength(2)
  })

  it('a save is kept once the server confirms it, never while it could still fail', async () => {
    const storage = await used({ weight_unit: 'lbs' })
    const { store, reads, saves } = setup(storage)
    await store.getState().fetch()
    await flush()
    await reads[0].fail()
    const lost = store.getState().update({ weight_unit: 'kg' }).catch(() => 'lost')
    await flush()
    expect((await copy(storage)).settings.weight_unit).toBe('lbs')
    await saves[0].fail()
    await lost
    expect((await copy(storage)).settings.weight_unit).toBe('lbs')
    void store.getState().update({ weight_unit: 'kg' })
    await flush()
    await saves[1].ok()
    expect((await copy(storage)).settings.weight_unit).toBe('kg')
  })

  it('a save made while the read behind the copy is out is not undone by it', async () => {
    const storage = await used({ weight_unit: 'lbs' })
    const { store, reads, saves } = setup(storage)
    await store.getState().fetch()
    await flush()
    void store.getState().update({ weight_unit: 'kg' })
    await flush()
    await saves[0].ok()
    await reads[0].ok(row({ weight_unit: 'lbs', calorie_target: 1800 }))
    expect(store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 1800 })
    expect((await copy(storage)).settings).toMatchObject({ weight_unit: 'kg', calorie_target: 1800 })
  })

  it('another account, another server or an unreadable copy is ignored', async () => {
    const storage = await used({ weight_unit: 'kg' })
    for (const who of [bo, { user_id: 1, server_url: 'https://b' }]) {
      const { store, reads } = setup(storage, () => who)
      void store.getState().fetch()
      await flush()
      expect(store.getState().loaded).toBe(false)
      expect(store.getState().settings.weight_unit).toBe('lbs')
      expect(reads).toHaveLength(1)
    }
    await storage.set(COPY, '{{{')
    const { store } = setup(storage)
    void store.getState().fetch()
    await flush()
    expect(store.getState().loaded).toBe(false)
  })

  it('a field that is missing or of an unknown shape is the default; an unknown unit drops the copy', async () => {
    const storage = createMemoryStorage()
    await put(storage, { weight_unit: 'kg', calorie_target: 'lots', shoe_size: 44 })
    const a = setup(storage)
    await a.store.getState().fetch()
    expect(a.store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 2000, protein_target: 150 })
    expect(a.store.getState().settings).not.toHaveProperty('shoe_size')
    await put(storage, { weight_unit: 'stone' })
    const b = setup(storage)
    void b.store.getState().fetch()
    await flush()
    expect(b.store.getState().loaded).toBe(false)
  })

  it('an old install has no copy: it waits for the read as before', async () => {
    const { store, reads } = setup()
    void store.getState().fetch()
    await flush()
    expect(store.getState().loaded).toBe(false)
    expect(reads).toHaveLength(1)
  })

  it('signing out removes the copy, and a read still out changes nothing for the next person', async () => {
    const storage = await used({ weight_unit: 'kg', display_name: 'Ada' })
    let who = ada
    const { store, reads } = setup(storage, () => who)
    await store.getState().fetch()
    await flush()
    store.getState().reset()
    who = bo
    await reads[0].ok(row({ weight_unit: 'kg', display_name: 'Ada' }))
    expect(await storage.get(COPY)).toBeNull()
    void store.getState().fetch()
    await flush()
    expect(store.getState()).toMatchObject({ loaded: false })
    expect(store.getState().settings.display_name).toBe('')
  })

  it('signing out in the middle of reading the phone leaves nothing of that account', async () => {
    const storage = await used({ weight_unit: 'kg' })
    const { store } = setup(storage)
    const reading = store.getState().sync()
    store.getState().reset()
    await reading
    expect(store.getState()).toMatchObject({ loaded: false, assumedUnit: null })
    expect(store.getState().settings.weight_unit).toBe('lbs')
  })

  it('a stored done says done at once', async () => {
    const storage = await used({ onboarded_at: '2026-01-01T00:00:00Z' })
    const { store } = setup(storage)
    await store.getState().fetch()
    expect(store.getState()).toMatchObject({ loaded: true, onboardingGate: false, heldBack: false })
  })

  it('a stored null waits for the read, which may say another device finished it', async () => {
    const storage = await used({ onboarded_at: null, weight_unit: 'kg' })
    const { store, reads } = setup(storage)
    void store.getState().fetch()
    await flush()
    expect(store.getState()).toMatchObject({ loaded: false, heldBack: true, onboardingGate: null })
    await reads[0].ok(row({ onboarded_at: '2026-03-01T00:00:00Z' }))
    expect(store.getState()).toMatchObject({ loaded: true, heldBack: false, onboardingGate: false })
    store.getState().standOnCopy()
    expect(store.getState().settings.onboarded_at).toBe('2026-03-01T00:00:00Z')
  })

  it.each([
    ['the wait is over', async (s: ReturnType<typeof setup>) => s.store.getState().standOnCopy()],
    ['the read fails', async (s: ReturnType<typeof setup>) => s.reads[0].fail()],
  ])('and is stood on once %s', async (_when, happen) => {
    const storage = await used({ onboarded_at: null, weight_unit: 'kg' })
    const a = setup(storage)
    void a.store.getState().fetch()
    await flush()
    await happen(a)
    expect(a.store.getState()).toMatchObject({ loaded: true, loadFailed: false, heldBack: false, onboardingGate: true })
    expect(a.store.getState().settings.weight_unit).toBe('kg')
  })
})

// Tokens are shared by a browser's tabs; who the tab thinks it is, is not.
describe('a tab left open while another account signed in', () => {
  const theirs = row({ user_id: 2, weight_unit: 'lbs', calorie_target: 3300, display_name: 'Bo' })

  it('takes nothing from a read that answers for someone else', async () => {
    const storage = await used({ weight_unit: 'kg', calorie_target: 3100 })
    const { store, reads } = setup(storage)
    await store.getState().fetch()
    await flush()
    await reads[0].ok(theirs)
    expect(store.getState().settings).toMatchObject({ weight_unit: 'kg', calorie_target: 3100 })
    expect((await copy(storage)).settings.calorie_target).toBe(3100)
  })

  it('takes nothing from a save that answers for someone else', async () => {
    const storage = await used({ weight_unit: 'kg', calorie_target: 3100 })
    const { store, saves } = setup(storage)
    await store.getState().fetch()
    const lost = store.getState().update({ calorie_target: 2000 }).then(() => 'saved', () => 'refused')
    await flush()
    await saves[0].ok(theirs)
    expect(await lost).toBe('refused')
    expect(store.getState().settings.calorie_target).toBe(3100)
    expect((await copy(storage)).settings).toMatchObject({ calorie_target: 3100 })
  })

  it('keeps the waiting answers to itself while someone else is the signed-in user', async () => {
    const { store, storage, saves } = await onboarding()
    await storage.set('user', JSON.stringify({ id: 2 }))
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    await flush()
    expect(saves).toHaveLength(0)
    expect(await storage.get(PENDING)).not.toBeNull()
    await storage.set('user', JSON.stringify({ id: 1 }))
    void store.getState().sync()
    await flush()
    expect(saves).toHaveLength(1)
  })
})

describe('storage that fails', () => {
  const broken = () => {
    const fail = async () => { throw new Error('quota') }
    return { ...createMemoryStorage(), set: fail, remove: fail }
  }

  it('costs the copy and the record, not the session', async () => {
    const { store, reads, saves } = setup(broken())
    void store.getState().fetch()
    await flush()
    await reads[0].ok(row({ onboarded_at: null }))
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
    await expect(store.getState().finishOnboarding(answers)).resolves.toBe(false)
    expect(store.getState()).toMatchObject({ onboardingGate: false, onboardingPending: true })
    void store.getState().sync()
    await flush()
    await saves[0].ok()
    await flush()
    expect(store.getState().onboardingPending).toBe(false)
  })

  it('reads that throw leave it to the server', async () => {
    const storage = { ...createMemoryStorage(), get: async () => { throw new Error('locked') } }
    const { store, reads } = setup(storage)
    void store.getState().fetch().catch(() => {})
    await flush()
    if (reads[0]) await reads[0].ok(row({ weight_unit: 'kg' }))
    expect(store.getState()).toMatchObject({ loaded: true })
  })
})

describe('a change of server with the same account signed in', () => {
  const elsewhere: SessionOwner = { user_id: 1, server_url: 'https://b' }

  it('carries nothing over, stands on that server\'s own copy, and reads', async () => {
    const storage = await used({ weight_unit: 'kg', calorie_target: 3100 })
    await put(storage, row({ weight_unit: 'lbs', calorie_target: 1800 }), elsewhere)
    // `put` wrote b's copy alone; a's comes back with its own read.
    await storage.set(COPY, JSON.stringify({
      ...(await kept(storage, COPY)),
      [slot(ada)]: { owner: ada, settings: row({ weight_unit: 'kg', calorie_target: 3100 }) },
    }))
    let who = ada
    const { store, reads } = setup(storage, () => who)
    await store.getState().fetch()
    await flush()
    who = elsewhere
    const moved = store.getState().changeServer()
    expect(store.getState().settings.calorie_target).toBe(2000)
    await moved
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
    expect(store.getState().settings).toMatchObject({ weight_unit: 'lbs', calorie_target: 1800 })
    await flush()
    // The old server's read, answering late, changes nothing.
    await reads[0].ok(row({ weight_unit: 'kg', calorie_target: 3100 }))
    expect(store.getState().settings.calorie_target).toBe(1800)
    await reads[1].ok(row({ calorie_target: 1900 }))
    expect(store.getState().settings.calorie_target).toBe(1900)
    // And each server keeps its own.
    expect((await copy(storage)).settings.calorie_target).toBe(3100)
    expect((await copy(storage, elsewhere)).settings.calorie_target).toBe(1900)
  })

  it('with no copy there, nothing is claimed until the read answers', async () => {
    const storage = await used({ weight_unit: 'kg', display_name: 'Ada' })
    let who = ada
    const { store, reads } = setup(storage, () => who)
    await store.getState().fetch()
    who = elsewhere
    await store.getState().changeServer()
    await flush()
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: true })
    expect(store.getState().settings.display_name).toBe('')
    expect(unitKnown(store.getState())).toBe(false)
    await reads[reads.length - 1].ok(row({ weight_unit: 'lbs' }))
    expect(store.getState()).toMatchObject({ loadFailed: false })
  })

  it('before the first read has settled, asks again', async () => {
    let who = ada
    const { store, reads } = setup(createMemoryStorage(), () => who)
    void store.getState().fetch()
    await flush()
    who = elsewhere
    void store.getState().changeServer()
    await flush()
    expect(reads).toHaveLength(2)
    await reads[0].ok(row({ calorie_target: 3100 }))
    expect(store.getState().loaded).toBe(false)
    await reads[1].ok(row({ calorie_target: 1900 }))
    expect(store.getState()).toMatchObject({ loaded: true, loadFailed: false })
    expect(store.getState().settings.calorie_target).toBe(1900)
  })

  it('does not send the last server\'s waiting answers to the new one', async () => {
    let who = ada
    const storage = createMemoryStorage()
    const { store, saves, reads } = setup(storage, () => who)
    void store.getState().fetch()
    await flush()
    await reads[0].ok(row({ onboarded_at: null }))
    await store.getState().finishOnboarding({ weight_unit: 'kg' })
    who = elsewhere
    await store.getState().changeServer()
    void store.getState().sync()
    await flush()
    expect(saves).toHaveLength(0)
    expect(await storage.get(PENDING)).not.toBeNull()
  })

  it('signing out takes every server\'s copy', async () => {
    const storage = await used()
    await put(storage, row(), elsewhere)
    const { store } = setup(storage)
    store.getState().reset()
    await flush()
    expect(await storage.get(COPY)).toBeNull()
  })
})

describe('the unit a person answered', () => {
  it('counts as known, survives a restart, and gives way to the server', async () => {
    const first = setup()
    void first.store.getState().fetch()
    await flush()
    await first.reads[0].fail()
    first.store.getState().assumeUnit('kg')
    await flush()
    expect(unitKnown(first.store.getState())).toBe(true)
    expect(first.saves).toHaveLength(0)

    const next = setup(first.storage)
    void next.store.getState().fetch()
    await flush()
    // Not the account's settings, so nothing that needs those is opened by it.
    expect(next.store.getState()).toMatchObject({ loaded: false, assumedUnit: 'kg' })
    expect(next.store.getState().settings.weight_unit).toBe('kg')
    await next.reads[0].ok(row({ weight_unit: 'lbs' }))
    expect(next.store.getState().assumedUnit).toBeNull()
    expect(next.store.getState().settings.weight_unit).toBe('lbs')
    expect((await copy(next.storage)).unit).toBeUndefined()
  })

  it('can be corrected for as long as no read has given the account its own', async () => {
    const { store, reads, storage } = setup()
    void store.getState().fetch()
    await flush()
    await reads[0].fail()
    store.getState().assumeUnit('kg')
    store.getState().assumeUnit('lbs')
    await flush()
    expect(store.getState()).toMatchObject({ assumedUnit: 'lbs' })
    expect(store.getState().settings.weight_unit).toBe('lbs')
    expect((await copy(storage)).unit).toBe('lbs')
  })

  it('does not override a unit already known', async () => {
    const storage = await used({ weight_unit: 'kg' })
    const { store } = setup(storage)
    await store.getState().fetch()
    store.getState().assumeUnit('lbs')
    expect(store.getState().settings.weight_unit).toBe('kg')
  })
})

const answers = { goal: 'build_muscle', days_per_week: 3, weight_unit: 'kg' } as const

// A new account mid-onboarding, with the server silent from here on.
async function onboarding() {
  const a = setup()
  void a.store.getState().fetch()
  await flush()
  await a.reads[0].ok(row({ onboarded_at: null }))
  await flush()
  return a
}

describe('onboarding finished on the phone', () => {
  it('is done at once, kept with its owner and answers, with no request waited for', async () => {
    const { store, storage, saves } = await onboarding()
    await expect(store.getState().finishOnboarding(answers)).resolves.toBe(true)
    expect(store.getState()).toMatchObject({ onboardingGate: false, onboardingPending: true })
    expect(store.getState().settings.weight_unit).toBe('kg')
    expect(await kept(storage, PENDING)).toEqual({ owner: ada, answers })
    expect(saves).toHaveLength(0)
  })

  it('survives a restart, and lies over what a read brings', async () => {
    const a = await onboarding()
    await a.store.getState().finishOnboarding(answers)
    const b = setup(a.storage)
    await b.store.getState().fetch()
    expect(b.store.getState()).toMatchObject({ onboardingGate: false, onboardingPending: true })
    expect(b.store.getState().settings.weight_unit).toBe('kg')
    await flush()
    await b.reads[0].ok(row({ weight_unit: 'lbs', onboarded_at: null, calorie_target: 1800 }))
    expect(b.store.getState().settings).toMatchObject({ weight_unit: 'kg', goal: 'build_muscle', calorie_target: 1800 })
    expect(b.store.getState().onboardingGate).toBe(false)
  })

  it('is sent once at a time, and goes away when the server has it', async () => {
    const { store, storage, saves } = await onboarding()
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    void store.getState().sync()
    await flush()
    expect(saves.map((s) => s.patch)).toEqual([{ ...answers, onboarding_done: true }])
    await saves[0].ok()
    await flush()
    expect(await storage.get(PENDING)).toBeNull()
    expect(store.getState()).toMatchObject({ onboardingPending: false, onboardingGate: false })
    expect((await copy(storage)).settings).toMatchObject({ weight_unit: 'kg', onboarded_at: '2026-02-02T00:00:00Z' })
    await store.getState().sync()
    expect(saves).toHaveLength(1)
  })

  it('stays through a lost answer and goes out again', async () => {
    const { store, storage, saves } = await onboarding()
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    await flush()
    await saves[0].fail()
    expect(store.getState().onboardingPending).toBe(true)
    expect(store.getState().settings.weight_unit).toBe('kg')
    void store.getState().sync()
    await flush()
    await saves[1].ok()
    await flush()
    expect(await storage.get(PENDING)).toBeNull()
  })

  it('never goes beside an earlier save of the same field', async () => {
    const { store, saves } = await onboarding()
    void store.getState().update({ weight_unit: 'lbs' })
    await flush()
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    await flush()
    expect(saves).toHaveLength(1)
    await saves[0].ok()
    expect(saves).toHaveLength(2)
    expect(saves[1].patch).toMatchObject({ weight_unit: 'kg', onboarding_done: true })
  })

  it('a later choice replaces the waiting one, whether or not it gets through yet', async () => {
    const { store, storage, saves } = await onboarding()
    await store.getState().finishOnboarding(answers)
    void store.getState().update({ weight_unit: 'lbs' })
    await flush()
    expect((await kept(storage, PENDING)).answers).not.toHaveProperty('weight_unit')
    await saves[0].ok()
    void store.getState().sync()
    await flush()
    expect(saves[1].patch).not.toHaveProperty('weight_unit')
    expect(store.getState().settings.weight_unit).toBe('lbs')
  })

  it('a later choice that fails leaves the waiting one', async () => {
    const { store, storage, saves } = await onboarding()
    await store.getState().finishOnboarding(answers)
    const lost = store.getState().update({ weight_unit: 'lbs' }).catch(() => 'lost')
    await flush()
    await saves[0].fail()
    await lost
    expect((await kept(storage, PENDING)).answers.weight_unit).toBe('kg')
    expect(store.getState().settings.weight_unit).toBe('kg')
  })

  it('a refusal tries the unit alone, then the done flag alone', async () => {
    const { store, storage, saves, reads } = await onboarding()
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    await flush()
    await saves[0].fail(refusal(400, 'VALIDATION'))
    await flush()
    expect(saves[1].patch).toEqual({ weight_unit: 'kg', onboarding_done: true })
    await saves[1].fail(refusal(400, 'VALIDATION'))
    await flush()
    expect(saves[2].patch).toEqual({ onboarding_done: true })
    await saves[2].ok()
    await flush()
    expect(await storage.get(PENDING)).toBeNull()
    expect(store.getState().onboardingGate).toBe(false)
    // And what the server does hold is read back over the dropped answers.
    await reads[1].ok(row({ weight_unit: 'lbs' }))
    expect(store.getState().settings.weight_unit).toBe('lbs')
  })

  it.each([401, 408, 429, 502])('a %s keeps the answers', async (status) => {
    const { store, storage, saves } = await onboarding()
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    await flush()
    await saves[0].fail(refusal(status, 'X'))
    await flush()
    expect(saves).toHaveLength(1)
    expect((await kept(storage, PENDING)).answers).toEqual(answers)
  })

  it('survives sign-out and goes out when the same person is back, not for another', async () => {
    let who = ada
    const storage = createMemoryStorage()
    const { store, saves, reads } = setup(storage, () => who)
    void store.getState().fetch()
    await flush()
    await reads[0].ok(row({ onboarded_at: null }))
    await store.getState().finishOnboarding(answers)
    store.getState().reset()
    who = bo
    await store.getState().sync()
    expect(store.getState().onboardingPending).toBe(false)
    expect(saves).toHaveLength(0)
    store.getState().reset()
    who = ada
    void store.getState().sync()
    await flush()
    expect(saves).toHaveLength(1)
  })

  it('a sign-out while it is on its way does not lose it, and an answer that arrives then clears it', async () => {
    const { store, storage, saves } = await onboarding()
    await store.getState().finishOnboarding(answers)
    void store.getState().sync()
    await flush()
    store.getState().reset()
    await saves[0].fail()
    expect(await storage.get(PENDING)).not.toBeNull()
    void store.getState().sync()
    await flush()
    store.getState().reset()
    await saves[1].ok()
    await flush()
    expect(await storage.get(PENDING)).toBeNull()
    expect(store.getState().onboardingPending).toBe(false)
  })

  it('an account being deleted forgets it', async () => {
    const { store, storage } = await onboarding()
    await store.getState().finishOnboarding(answers)
    await store.getState().dropOnboarding()
    expect(await storage.get(PENDING)).toBeNull()
  })
})

describe('preferences that follow the account', () => {
  it('are kept on the phone, so a start with no answer keeps food and weight hidden and the plates', async () => {
    const plates = { bar: 15, sizes: [20, 5] }
    const storage = await used({ food_hidden: true, weight_hidden: true, less_motion: true, plates_kg: plates })
    const next = setup(storage)
    void next.store.getState().fetch()
    await flush()
    expect(next.store.getState().settings).toMatchObject({ food_hidden: true, weight_hidden: true, less_motion: true, plates_kg: plates })
  })

  it('one is saved by itself, and a refusal puts only it back', async () => {
    const { store, reads, saves } = setup()
    void store.getState().fetch()
    await flush()
    await reads[0].ok(row({ food_hidden: false, less_motion: false }))
    const done = store.getState().update({ food_hidden: true }).catch(() => 'refused')
    const other = store.getState().update({ less_motion: true })
    await flush()
    expect(saves.map((s) => s.patch)).toEqual([{ food_hidden: true }, { less_motion: true }])
    await saves[0].fail(refusal(400, 'INVALID_FIELDS'))
    expect(await done).toBe('refused')
    // The other one is still on its way, and stays as chosen.
    expect(store.getState().settings).toMatchObject({ food_hidden: false, less_motion: true })
    await saves[1].ok()
    await other
    expect(store.getState().settings).toMatchObject({ food_hidden: false, less_motion: true })
  })

  it('a server that does not know them leaves them as the phone has them', async () => {
    const plates = { bar: 15, sizes: [20, 5] }
    const storage = await used({ food_hidden: true, weight_hidden: true, plates_kg: plates })
    const next = setup(storage)
    void next.store.getState().fetch()
    await flush()
    // An older server's row: none of the five.
    await next.reads[0].ok(row())
    expect(next.store.getState().settings).toMatchObject({ food_hidden: true, weight_hidden: true, plates_kg: plates, less_motion: false })
    expect((await copy(next.storage)).settings).toMatchObject({ food_hidden: true, weight_hidden: true, plates_kg: plates })
  })

  it('on such a server a change is still there after the next read and the next start', async () => {
    const first = setup()
    void first.store.getState().fetch()
    await flush()
    await first.reads[0].ok(row())
    const done = first.store.getState().update({ less_motion: true })
    await flush()
    await first.saves[0].ok(row())
    await done
    await flush()
    const next = setup(first.storage)
    void next.store.getState().fetch()
    await flush()
    await next.reads[0].ok(row())
    expect(next.store.getState().settings.less_motion).toBe(true)
  })
})
