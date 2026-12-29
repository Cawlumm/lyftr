import { createAuthStore } from './auth'
import { createServerStore } from './server'
import { createThemeStore } from './theme'
import { createMemoryStorage } from '../testing/memoryStorage'
import { STORAGE_KEYS } from '../storage'
import type { Phone } from '../backend'
import type { LyftrClient } from '../client'

// A storage read that rejects (a key store that refuses) must not leave the app on its opening
// picture, and must not cost anybody their session or their place.
const person = { id: 1, email: '', created_at: '2026-01-01T00:00:00Z' }
const account = { id: 7, email: 'a@b.c', created_at: '2026-01-01T00:00:00Z' }
const SESSION = [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user] as const

// `refusing` says how many reads of a key are refused from now on.
async function flaky(session: boolean) {
  const kept = createMemoryStorage()
  if (session) {
    await kept.set(STORAGE_KEYS.access, 'tok')
    await kept.set(STORAGE_KEYS.refresh, 'ref')
    await kept.set(STORAGE_KEYS.user, JSON.stringify(account))
  }
  await kept.set(STORAGE_KEYS.serverUrl, 'https://lyftr.example.com')
  let left: Record<string, number> = {}
  const remove = jest.fn(kept.remove)
  const storage = {
    set: kept.set,
    remove,
    get: async (key: string) => {
      if ((left[key] ?? 0) > 0) { left[key]--; throw new Error('refused') }
      return kept.get(key)
    },
  }
  const refuse = (keys: readonly string[], times = Infinity) => { left = Object.fromEntries(keys.map((k) => [k, times])) }
  return { storage, kept, remove, refuse }
}

const client = () => ({ userAPI: { me: jest.fn(async () => account) } }) as unknown as LyftrClient

async function app(opts: { session?: boolean; here?: { inUse: boolean } | null; broken?: boolean; phone?: boolean }) {
  const s = await flaky(!!opts.session)
  const phone = {
    find: jest.fn(async () => { if (opts.broken) throw new Error('unreadable'); return opts.here ? { user: person, inUse: opts.here.inUse } : null }),
    rest: jest.fn(async () => {}),
  }
  const useServer = createServerStore(s.storage)
  const onPhone = opts.phone === false ? null : { phone: phone as unknown as Phone, server: () => useServer.getState() }
  const useAuth = createAuthStore(client(), s.storage, onPhone)
  return { ...s, phone, useServer, useAuth, auth: () => useAuth.getState() }
}

const untouched = async (a: Awaited<ReturnType<typeof app>>) => {
  expect(a.remove).not.toHaveBeenCalled()
  for (const key of SESSION) expect(await a.kept.get(key)).not.toBeNull()
}

describe('a sign-in that cannot be read at the start', () => {
  it.each([['with the phone', true], ['without it', false]])('%s: settles signed out, keeps the session, and signs back in once read', async (_name, phone) => {
    const a = await app({ session: true, phone })
    a.refuse(SESSION)

    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isHydrated: true, isAuthenticated: false, place: null, user: null, sessionUnread: true })
    await untouched(a)

    a.refuse([])
    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'server', user: account, sessionUnread: false })
  })

  it('is tried once more before giving up', async () => {
    const a = await app({ session: true })
    a.refuse([STORAGE_KEYS.access], 1)

    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'server', sessionUnread: false })
    expect(a.phone.find).not.toHaveBeenCalled()
  })

  it('data on the phone that is not in use is still offered, and the phone is not entered', async () => {
    const a = await app({ session: true, here: { inUse: false } })
    a.refuse(SESSION)

    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isHydrated: true, isAuthenticated: false, place: null, phoneData: true })
  })

  it('the person on the phone gets in all the same', async () => {
    const a = await app({ here: { inUse: true } })
    a.refuse(SESSION)

    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isHydrated: true, isAuthenticated: true, place: 'phone', user: person, sessionUnread: false })
  })

  it('the person on the phone comes back once their data opens', async () => {
    const a = await app({ here: { inUse: true }, broken: true })
    a.refuse(SESSION)
    await a.auth().hydrate()
    expect(a.auth()).toMatchObject({ isHydrated: true, place: null, phoneFailed: true })

    a.refuse([])
    a.phone.find.mockImplementation(async () => ({ user: person, inUse: true }))
    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'phone', phoneFailed: false })
  })

  it('an address that cannot be read clears nothing', async () => {
    const a = await app({ session: true })
    a.refuse([STORAGE_KEYS.serverUrl])

    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isHydrated: true, isAuthenticated: false, sessionUnread: true })
    await untouched(a)
  })

  it('a stored account that is not readable as one settles too', async () => {
    const a = await app({ session: true })
    await a.kept.set(STORAGE_KEYS.user, '{')

    await a.auth().hydrate()

    expect(a.auth()).toMatchObject({ isHydrated: true, isAuthenticated: false, sessionUnread: true })
  })
})

describe('the other stores the start waits for', () => {
  it('server: settles, and writes nothing', async () => {
    const s = await flaky(false)
    s.refuse([STORAGE_KEYS.serverUrl])
    const useServer = createServerStore(s.storage, { defaultServerUrl: 'https://cloud.example.com' })

    await useServer.getState().hydrate()

    expect(useServer.getState()).toMatchObject({ isHydrated: true, serverUrl: 'https://cloud.example.com' })
    expect(s.remove).not.toHaveBeenCalled()
    expect(await s.kept.get(STORAGE_KEYS.serverUrl)).toBe('https://lyftr.example.com')
  })

  it('server: one refused read is tried again', async () => {
    const s = await flaky(false)
    s.refuse([STORAGE_KEYS.serverUrl], 1)
    const useServer = createServerStore(s.storage)

    await useServer.getState().hydrate()

    expect(useServer.getState().serverUrl).toBe('https://lyftr.example.com')
  })

  it('theme: settles on the default', async () => {
    const useTheme = createThemeStore({ ...createMemoryStorage(), get: async () => { throw new Error('refused') } }, 'dark')

    await useTheme.getState().hydrate()

    expect(useTheme.getState()).toMatchObject({ isHydrated: true, mode: 'dark', choice: 'dark' })
  })
})
