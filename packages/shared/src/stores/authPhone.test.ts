import { createAuthStore, PHONE_WAIT_MS } from './auth'
import { createServerStore, ownServerUrl, needsOwnServerUrl, PHONE_OWNER } from './server'
import { createMemoryStorage } from '../testing/memoryStorage'
import { STORAGE_KEYS } from '../storage'
import type { Phone } from '../backend'
import type { LyftrClient } from '../client'

// The start table (docs/guides/phone.md) and what entering and leaving the phone may touch.
const person = { id: 1, email: '', created_at: '2026-01-01T00:00:00Z' }
const account = { id: 7, email: 'a@b.c', created_at: '2026-01-01T00:00:00Z' }
const server = 'https://lyftr.example.com'
const cloud = 'https://cloud.example.com'
const demo = 'https://demo.example.com'

async function app(opts: { session?: boolean; address?: string; cloudUrl?: string; here?: { inUse: boolean } | null; broken?: boolean; onDemo?: boolean; holder?: { signedIn: boolean; unclaimed: boolean } } = {}) {
  const storage = createMemoryStorage()
  if (opts.session) {
    await storage.set(STORAGE_KEYS.access, 'tok')
    await storage.set(STORAGE_KEYS.refresh, 'ref')
    await storage.set(STORAGE_KEYS.user, JSON.stringify(account))
  }
  if (opts.address) await storage.set(STORAGE_KEYS.serverUrl, opts.address)
  if (opts.onDemo) await storage.set(STORAGE_KEYS.demo, '1')
  const phone = {
    find: jest.fn(async () => { if (opts.broken) throw new Error('unreadable'); return opts.here ? { user: person, inUse: opts.here.inUse } : null }),
    start: jest.fn(async () => person),
    rest: jest.fn(async () => {}),
    erase: jest.fn(async () => {}),
  }
  const client = { userAPI: { me: jest.fn(async () => account) }, authAPI: { logout: jest.fn(async () => {}), login: jest.fn(async () => ({ token: 't', refresh_token: 'r', user: account })) } }
  const useServer = createServerStore(storage, { defaultServerUrl: opts.cloudUrl, demoUrl: demo })
  const useAuth = createAuthStore(client as unknown as LyftrClient, storage, { phone: phone as unknown as Phone, server: () => useServer.getState(), ...(opts.holder ? { holder: async () => opts.holder! } : null) })
  // Both at once, as the root layout does.
  await Promise.all([useAuth.getState().hydrate(), useServer.getState().hydrate()])
  return { storage, phone, client, useServer, useAuth, auth: () => useAuth.getState(), srv: () => useServer.getState() }
}

describe('who answers at the start', () => {
  it.each([['an own address', { address: server }], ['the hosted one', { cloudUrl: cloud }]])(
    'a session and %s: the server, and the phone is never opened', async (_name, where) => {
      const a = await app({ session: true, ...where, here: { inUse: true } })
      expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'server', user: account })
      expect(a.phone.find).not.toHaveBeenCalled()
      expect(a.client.userAPI.me).toHaveBeenCalled()
    })

  it('a session with no address is a leftover: cleared, and on to the next row', async () => {
    const a = await app({ session: true })
    expect(a.auth()).toMatchObject({ isAuthenticated: false, place: null, user: null, isHydrated: true })
    for (const key of [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user]) expect(await a.storage.get(key)).toBeNull()
    expect(a.phone.find).toHaveBeenCalled()
    expect(a.client.authAPI.logout).not.toHaveBeenCalled()
  })

  it('no session and a person in use: the phone, with no request', async () => {
    const a = await app({ here: { inUse: true }, address: server })
    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'phone', user: person })
    expect(a.srv()).toMatchObject({ serverUrl: PHONE_OWNER.server_url, homeUrl: server, isHydrated: true })
    expect(a.client.userAPI.me).not.toHaveBeenCalled()
  })

  it('no session and a person not in use: signed out, and the data is known', async () => {
    const a = await app({ here: { inUse: false } })
    expect(a.auth()).toMatchObject({ isAuthenticated: false, place: null, phoneData: true })
    expect(a.srv().serverUrl).toBe('')
  })

  it('nothing: signed out', async () => {
    const a = await app()
    expect(a.auth()).toMatchObject({ isAuthenticated: false, place: null, phoneData: false, isHydrated: true })
  })

  it('where it takes an account, only the person signed in to one goes straight in', async () => {
    const own = await app({ here: { inUse: true }, holder: { signedIn: true, unclaimed: false } })
    expect(own.auth()).toMatchObject({ isAuthenticated: true, place: 'phone' })

    const nobodys = await app({ here: { inUse: true }, holder: { signedIn: false, unclaimed: true } })
    expect(nobodys.auth()).toMatchObject({ isAuthenticated: false, place: null, phoneData: true })
    await nobodys.auth().enterPhone()
    expect(nobodys.auth().isAuthenticated).toBe(false)
    expect(nobodys.phone.start).not.toHaveBeenCalled()

    // Another account's, or half a download: nothing to offer.
    const others = await app({ here: { inUse: true }, holder: { signedIn: false, unclaimed: false } })
    expect(others.auth()).toMatchObject({ isAuthenticated: false, phoneData: false })
  })

  it('data that cannot be opened still lets the app start', async () => {
    const a = await app({ broken: true })
    expect(a.auth()).toMatchObject({ isHydrated: true, isAuthenticated: false, phoneFailed: true })
  })
})

describe('entering and leaving the phone', () => {
  it('keeps the stored server address, before, during and after', async () => {
    const a = await app({ address: server })
    await a.auth().enterPhone()
    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'phone', user: person })
    expect(a.srv().serverUrl).toBe('phone')
    expect(ownServerUrl(a.srv())).toBe(server)
    expect(await a.storage.get(STORAGE_KEYS.serverUrl)).toBe(server)
    await a.auth().logout()
    expect(a.srv()).toMatchObject({ serverUrl: server, homeUrl: '', phone: false })
    expect(await a.storage.get(STORAGE_KEYS.serverUrl)).toBe(server)
  })

  it('an address typed meanwhile is stored and waits', async () => {
    const a = await app()
    await a.auth().enterPhone()
    await a.srv().setServerUrl(server)
    expect(a.srv().serverUrl).toBe('phone')
    expect(ownServerUrl(a.srv())).toBe(server)
    await a.auth().logout()
    expect(a.srv().serverUrl).toBe(server)
  })

  it('reads the server to go back to for the sign-in sheet', async () => {
    const a = await app({ cloudUrl: cloud })
    await a.auth().enterPhone()
    expect(ownServerUrl(a.srv())).toBe('')
    a.srv().chooseSelfHosted()
    expect(needsOwnServerUrl(a.srv())).toBe(true)
  })

  it('leaving only rests the data and tells no server', async () => {
    const a = await app({ here: { inUse: true } })
    await a.auth().logout()
    expect(a.phone.rest).toHaveBeenCalled()
    expect(a.phone.erase).not.toHaveBeenCalled()
    expect(a.client.authAPI.logout).not.toHaveBeenCalled()
    expect(a.auth()).toMatchObject({ isAuthenticated: false, place: null, phoneData: true })
  })

  // Signing out reads whether there is any, so that Welcome can offer it; nothing is written.
  it('signing in to and out of a server never changes the phone\'s data', async () => {
    const a = await app({ address: server, here: { inUse: false } })
    a.phone.find.mockClear()
    await a.auth().login('a@b.c', 'password')
    expect(a.auth().place).toBe('server')
    expect(a.phone.find).not.toHaveBeenCalled()
    await a.auth().logout()
    expect(a.client.authAPI.logout).toHaveBeenCalledWith('r')
    expect(a.phone.find).toHaveBeenCalledTimes(1)
    for (const call of [a.phone.start, a.phone.rest, a.phone.erase]) expect(call).not.toHaveBeenCalled()
  })

  it('a signed-in person is not moved to the phone', async () => {
    const a = await app({ session: true, address: server })
    await a.auth().enterPhone()
    expect(a.auth().place).toBe('server')
    expect(a.phone.start).not.toHaveBeenCalled()
  })

  it('without a phone there is nothing to enter', async () => {
    const storage = createMemoryStorage()
    const useAuth = createAuthStore({} as LyftrClient, storage)
    await useAuth.getState().enterPhone()
    expect(useAuth.getState()).toMatchObject({ isAuthenticated: false, place: null })
  })
})

function later<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}
const answer = { token: 't', refresh_token: 'r', user: account }

describe('a sign-in and the phone never both win', () => {
  // Who is signed in always matches who answers, at every change either store announces.
  const watch = (a: Awaited<ReturnType<typeof app>>) => {
    const mixed: string[] = []
    const look = () => {
      const { isAuthenticated, user } = a.auth()
      if (isAuthenticated && (user?.id === person.id) !== (a.srv().serverUrl === 'phone')) mixed.push(`${user?.id}@${a.srv().serverUrl}`)
    }
    a.useAuth.subscribe(look)
    a.useServer.subscribe(look)
    return mixed
  }

  it.each(['login', 'register'] as const)('%s answering after the phone was entered leaves the phone first', async (way) => {
    const a = await app({ address: server })
    const sent = later<typeof answer>()
    Object.assign(a.client.authAPI, { [way]: jest.fn(() => sent.promise) })
    const signing = a.auth()[way]('a@b.c', 'password')
    await a.auth().enterPhone()
    const mixed = watch(a)
    sent.resolve(answer)
    await signing
    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'server', user: account, justRegistered: way === 'register' })
    expect(a.srv()).toMatchObject({ serverUrl: server, phone: false })
    expect(a.phone.rest).toHaveBeenCalledTimes(1)
    expect(mixed).toEqual([])
    await a.auth().logout()
    expect(a.client.authAPI.logout).toHaveBeenCalledWith('r')
  })

  it('signing in while on the phone leaves it', async () => {
    const a = await app({ address: server, here: { inUse: true } })
    const mixed = watch(a)
    await a.auth().login('a@b.c', 'password')
    expect(a.auth()).toMatchObject({ place: 'server', user: account, phoneData: true })
    expect(a.srv().serverUrl).toBe(server)
    expect(a.phone.rest).toHaveBeenCalledTimes(1)
    expect(mixed).toEqual([])
  })

  it('a phone that cannot be rested keeps the phone and drops the new session', async () => {
    const a = await app({ address: server, here: { inUse: true } })
    a.phone.rest.mockRejectedValueOnce(new Error('full'))
    await expect(a.auth().login('a@b.c', 'password')).rejects.toThrow('full')
    expect(a.auth()).toMatchObject({ place: 'phone', isLoading: false })
    for (const key of [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user]) expect(await a.storage.get(key)).toBeNull()
  })

  it('a sign-in landing while the phone starts is kept, and the data put back to rest', async () => {
    const a = await app({ address: server })
    const started = later<typeof person>()
    a.phone.start.mockImplementationOnce(() => started.promise)
    const entering = a.auth().enterPhone()
    await a.auth().login('a@b.c', 'password')
    started.resolve(person)
    await entering
    expect(a.auth()).toMatchObject({ place: 'server', user: account, phoneData: true })
    expect(a.srv().serverUrl).toBe(server)
    expect(a.phone.rest).toHaveBeenCalledTimes(1)
  })

  it('entering twice at once stays on the phone', async () => {
    const a = await app()
    await Promise.all([a.auth().enterPhone(), a.auth().enterPhone()])
    expect(a.auth().place).toBe('phone')
    expect(a.phone.rest).not.toHaveBeenCalled()
  })
})

describe('a demo sign-in in flight and the phone', () => {
  // The token on its way is the demo's: the address must stay the demo's, or the next call takes it elsewhere.
  const onDemo = async () => {
    const a = await app({ address: server })
    await a.srv().enterDemo()
    const sent = later<typeof answer>()
    a.client.authAPI.login = jest.fn(() => sent.promise)
    return { a, sent }
  }
  const demoWon = async (a: Awaited<ReturnType<typeof app>>) => {
    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'server', user: account })
    expect(a.srv()).toMatchObject({ serverUrl: demo, demo: true, phone: false, homeUrl: server })
    expect(await a.storage.get(STORAGE_KEYS.demo)).toBe('1')
  }

  it('the phone entered while the answer is on its way gives way', async () => {
    const { a, sent } = await onDemo()
    const signing = a.auth().login('a@b.c', 'password')
    await a.auth().enterPhone()
    sent.resolve(answer)
    await signing
    await demoWon(a)
    expect(a.phone.start).not.toHaveBeenCalled()
  })

  it('a phone already starting when the sign-in begins gives way, and rests its data', async () => {
    const { a, sent } = await onDemo()
    const started = later<typeof person>()
    a.phone.start.mockImplementationOnce(() => started.promise)
    const entering = a.auth().enterPhone()
    const signing = a.auth().login('a@b.c', 'password')
    started.resolve(person)
    await entering
    expect(a.auth()).toMatchObject({ isAuthenticated: false, place: null, phoneData: true })
    expect(a.srv()).toMatchObject({ serverUrl: demo, demo: true, phone: false })
    expect(a.phone.rest).toHaveBeenCalledTimes(1)
    sent.resolve(answer)
    await signing
    await demoWon(a)
  })

  it('a demo sign-in that failed does not keep the phone out', async () => {
    const { a } = await onDemo()
    a.client.authAPI.login = jest.fn(async () => { throw new Error('refused') })
    await expect(a.auth().login('a@b.c', 'password')).rejects.toThrow('refused')
    await a.auth().enterPhone()
    expect(a.auth().place).toBe('phone')
  })
})

describe('a phone that never answers', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())
  const never = () => new Promise<never>(() => {})

  it('does not hold the start up', async () => {
    const storage = createMemoryStorage()
    const useServer = createServerStore(storage)
    const useAuth = createAuthStore({} as LyftrClient, storage, { phone: { find: never } as unknown as Phone, server: () => useServer.getState() })
    void useAuth.getState().hydrate()
    await jest.advanceTimersByTimeAsync(10_000)
    expect(useAuth.getState()).toMatchObject({ isHydrated: true, isAuthenticated: false, phoneFailed: true })
  })

  it('fails the sign-out rather than leaving it waiting', async () => {
    const a = await app({ here: { inUse: true } })
    a.phone.rest.mockImplementationOnce(never)
    let failed: unknown = null
    void a.auth().logout().catch((e) => { failed = e })
    await jest.advanceTimersByTimeAsync(10_000)
    expect(failed).toBeInstanceOf(Error)
    expect(a.auth().place).toBe('phone')
  })
})

describe('the phone and the demo', () => {
  it('a session on the demo is a server one, with no address of its own', async () => {
    const a = await app({ session: true, onDemo: true, here: { inUse: true } })
    expect(a.auth()).toMatchObject({ isAuthenticated: true, place: 'server' })
    expect(a.srv()).toMatchObject({ serverUrl: demo, demo: true, phone: false })
    expect(a.phone.find).not.toHaveBeenCalled()
  })

  it('phone, then demo, then leaving: the address from before both', async () => {
    const a = await app({ address: server })
    await a.auth().enterPhone()
    await a.srv().enterDemo()
    expect(a.srv()).toMatchObject({ serverUrl: demo, demo: true, phone: false, homeUrl: server })
    expect(ownServerUrl(a.srv())).toBe(server)
    await a.srv().leaveDemo()
    expect(a.srv()).toMatchObject({ serverUrl: server, demo: false, phone: false, homeUrl: '' })
    expect(await a.storage.get(STORAGE_KEYS.serverUrl)).toBe(server)
  })

  it('demo, then phone, then leaving: the address from before both, and no demo left', async () => {
    const a = await app({ address: server })
    await a.srv().enterDemo()
    await a.auth().enterPhone()
    expect(a.srv()).toMatchObject({ serverUrl: PHONE_OWNER.server_url, demo: false, phone: true, homeUrl: server })
    expect(await a.storage.get(STORAGE_KEYS.demo)).toBeNull()
    await a.auth().logout()
    expect(a.srv()).toMatchObject({ serverUrl: server, demo: false, phone: false, homeUrl: '' })
    expect(await a.storage.get(STORAGE_KEYS.serverUrl)).toBe(server)
  })

  it('a demo mark left behind does not take the phone over at the start', async () => {
    const a = await app({ address: server, onDemo: true, here: { inUse: true } })
    expect(a.auth().place).toBe('phone')
    expect(a.srv()).toMatchObject({ serverUrl: PHONE_OWNER.server_url, demo: false, phone: true, homeUrl: server })
    expect(await a.storage.get(STORAGE_KEYS.demo)).toBeNull()
  })
})

describe('a start that comes too late', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  // The phone does its jobs in order, so a rest asked for now lands after the start.
  it('is followed by a rest, so that the next launch does not open the phone', async () => {
    const a = await app()
    a.phone.start.mockImplementation(() => new Promise(() => {}))
    const entering = a.auth().enterPhone().catch((e) => e)
    await jest.advanceTimersByTimeAsync(PHONE_WAIT_MS)
    expect(await entering).toBeInstanceOf(Error)
    expect(a.phone.rest).toHaveBeenCalledTimes(1)
    expect(a.auth()).toMatchObject({ isAuthenticated: false, place: null })
  })
})

// The phone is not looked at while a session holds the start, so leaving the session has to look.
describe('after a sign-out from a server or the sample', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0))

  it.each([
    ['a server, after a restart on it', { session: true, address: server }],
    ['the sample, after a restart in it', { session: true, onDemo: true }],
  ])('%s: the data on the phone is known again', async (_name, where) => {
    const a = await app({ ...where, here: { inUse: false } })
    expect(a.phone.find).not.toHaveBeenCalled()
    await a.auth().logout()
    await settle()
    expect(a.auth()).toMatchObject({ isAuthenticated: false, phoneData: true })
  })

  it('says nothing is there where nothing is', async () => {
    const a = await app({ session: true, address: server })
    await a.auth().logout()
    await settle()
    expect(a.auth().phoneData).toBe(false)
  })

  it('does not wait for the phone, and survives one that cannot be opened', async () => {
    const a = await app({ session: true, address: server, broken: true })
    a.phone.find.mockImplementationOnce(() => new Promise(() => {}))
    jest.useFakeTimers()
    await a.auth().logout()
    expect(a.auth().isAuthenticated).toBe(false)
    await jest.advanceTimersByTimeAsync(PHONE_WAIT_MS)
    expect(a.auth().phoneData).toBe(false)
    jest.useRealTimers()
  })
})
