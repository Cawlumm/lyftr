import { createAuthStore } from './auth'
import { createMemoryStorage } from '../testing/memoryStorage'
import { STORAGE_KEYS } from '../storage'
import { uiMessage, type LyftrClient } from '../client'
import { i18n } from '../i18n'
import es from '../i18n/locales/es.json'
import type { AuthResponse } from '../types'

const fakeAuthResponse: AuthResponse = {
  token: 'access-123',
  refresh_token: 'refresh-456',
  user: { id: 1, email: 'demo@lyftr.local', created_at: '2026-01-01T00:00:00Z' },
}

// Minimal fake client — only the auth endpoints the store touches.
function fakeClient(overrides: Partial<AuthResponse> = {}, shouldFail = false): LyftrClient {
  const impl = async () => {
    if (shouldFail) {
      const err: any = new Error('bad creds')
      err.response = { data: { error: 'Invalid email or password' } }
      throw err
    }
    return { ...fakeAuthResponse, ...overrides }
  }
  return { authAPI: { login: impl, register: impl } } as unknown as LyftrClient
}

describe('auth store (storage-adapter DI)', () => {
  it('login persists tokens+user to storage and flips auth state', async () => {
    const storage = createMemoryStorage()
    const useAuth = createAuthStore(fakeClient(), storage)

    await useAuth.getState().login('demo@lyftr.local', 'password123')

    const state = useAuth.getState()
    expect(state.isAuthenticated).toBe(true)
    expect(state.user?.email).toBe('demo@lyftr.local')
    expect(await storage.get(STORAGE_KEYS.access)).toBe('access-123')
    expect(await storage.get(STORAGE_KEYS.refresh)).toBe('refresh-456')
    expect(JSON.parse((await storage.get(STORAGE_KEYS.user))!).id).toBe(1)
  })

  it('failed login surfaces the server error and stays logged out', async () => {
    const storage = createMemoryStorage()
    const useAuth = createAuthStore(fakeClient({}, true), storage)

    await expect(useAuth.getState().login('x@y.z', 'nope')).rejects.toBeTruthy()
    const state = useAuth.getState()
    expect(state.isAuthenticated).toBe(false)
    expect(uiMessage(state.error!)).toBe('Invalid email or password')
    expect(await storage.get(STORAGE_KEYS.access)).toBeNull()
  })

  it('keeps the fallback as a message key, so a failure already on screen follows the language', async () => {
    const client = {
      authAPI: { login: async () => { throw { response: { status: 401, data: {} } } }, register: async () => { throw { response: { status: 401, data: {} } } } },
    } as unknown as LyftrClient
    const useAuth = createAuthStore(client, createMemoryStorage())

    await expect(useAuth.getState().login('x@y.z', 'nope')).rejects.toBeTruthy()
    const failure = useAuth.getState().error!
    try {
      expect(uiMessage(failure)).toBe('Invalid email or password.')
      await i18n.changeLanguage('es')
      expect(uiMessage(failure)).toBe(es.auth.login.failed)
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('es then en: a coded login failure in the store re-renders in the active language', async () => {
    const client = {
      authAPI: {
        login: async () => { throw { response: { status: 401, data: { error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' } } } },
        register: async () => { throw new Error('unused') },
      },
    } as unknown as LyftrClient
    const useAuth = createAuthStore(client, createMemoryStorage())

    await expect(useAuth.getState().login('x@y.z', 'nope')).rejects.toBeTruthy()
    const failure = useAuth.getState().error!
    try {
      await i18n.changeLanguage('es')
      expect(uiMessage(failure)).toBe(es.errors.api.codes.INVALID_CREDENTIALS)
      await i18n.changeLanguage('en')
      expect(uiMessage(failure)).toBe('Invalid email or password.')
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('logout clears storage and state', async () => {
    const storage = createMemoryStorage()
    const useAuth = createAuthStore(fakeClient(), storage)
    await useAuth.getState().login('demo@lyftr.local', 'password123')

    await useAuth.getState().logout()

    expect(useAuth.getState().isAuthenticated).toBe(false)
    expect(await storage.get(STORAGE_KEYS.access)).toBeNull()
    expect(await storage.get(STORAGE_KEYS.user)).toBeNull()
  })

  it('hydrate restores auth state from seeded storage', async () => {
    const storage = createMemoryStorage({
      [STORAGE_KEYS.access]: 'seeded-token',
      [STORAGE_KEYS.user]: JSON.stringify(fakeAuthResponse.user),
    })
    const useAuth = createAuthStore(fakeClient(), storage)

    expect(useAuth.getState().isHydrated).toBe(false)
    await useAuth.getState().hydrate()

    const state = useAuth.getState()
    expect(state.isHydrated).toBe(true)
    expect(state.isAuthenticated).toBe(true)
    expect(state.user?.email).toBe('demo@lyftr.local')
  })
})

describe('auth store changeEmail', () => {
  const signedIn = () =>
    createMemoryStorage({
      [STORAGE_KEYS.access]: 'access-123',
      [STORAGE_KEYS.refresh]: 'refresh-456',
      [STORAGE_KEYS.user]: JSON.stringify(fakeAuthResponse.user),
    })

  it('trims the address, caches the returned user and leaves the tokens alone', async () => {
    const storage = signedIn()
    const calls: any[] = []
    const updated = { ...fakeAuthResponse.user, email: 'New@Example.com' }
    const client = {
      authAPI: {},
      userAPI: { changeEmail: async (d: any) => { calls.push(d); return updated } },
    } as unknown as LyftrClient
    const useAuth = createAuthStore(client, storage)
    await useAuth.getState().hydrate()

    const res = await useAuth.getState().changeEmail('  New@Example.com ', 'pw')

    expect(calls).toEqual([{ email: 'New@Example.com', current_password: 'pw' }])
    expect(res).toEqual(updated)
    expect(useAuth.getState().user).toEqual(updated)
    expect(JSON.parse((await storage.get(STORAGE_KEYS.user))!)).toEqual(updated)
    expect(await storage.get(STORAGE_KEYS.access)).toBe('access-123')
    expect(await storage.get(STORAGE_KEYS.refresh)).toBe('refresh-456')
  })

  it('rejects and changes nothing when the client fails', async () => {
    const storage = signedIn()
    const client = {
      authAPI: {},
      userAPI: { changeEmail: async () => { throw new Error('nope') } },
    } as unknown as LyftrClient
    const useAuth = createAuthStore(client, storage)
    await useAuth.getState().hydrate()

    await expect(useAuth.getState().changeEmail('b@x.com', 'pw')).rejects.toThrow('nope')

    expect(useAuth.getState().user).toEqual(fakeAuthResponse.user)
    expect(useAuth.getState().error).toBeNull()
    expect(JSON.parse((await storage.get(STORAGE_KEYS.user))!)).toEqual(fakeAuthResponse.user)
  })
})

describe('auth store logout and the server', () => {
  const signedIn = () =>
    createMemoryStorage({
      [STORAGE_KEYS.access]: 'access-123',
      [STORAGE_KEYS.refresh]: 'refresh-456',
      [STORAGE_KEYS.user]: JSON.stringify(fakeAuthResponse.user),
    })
  const withLogout = (logout: (t: string) => unknown, me?: () => Promise<unknown>) =>
    ({ authAPI: { logout }, userAPI: { me } }) as unknown as LyftrClient

  it('tells the server which refresh token to retire', async () => {
    const logout = jest.fn(async () => ({}))
    const useAuth = createAuthStore(withLogout(logout), signedIn())
    await useAuth.getState().logout()
    expect(logout).toHaveBeenCalledWith('refresh-456')
  })

  it('does not wait for a server that never answers', async () => {
    const storage = signedIn()
    const useAuth = createAuthStore(withLogout(() => new Promise(() => {})), storage)
    await useAuth.getState().logout()
    expect(useAuth.getState().isAuthenticated).toBe(false)
    expect(await storage.get(STORAGE_KEYS.refresh)).toBeNull()
  })

  it('signs out when the request fails, or throws before it starts', async () => {
    for (const logout of [async () => { throw new Error('offline') }, () => { throw new Error('sync') }]) {
      const storage = signedIn()
      const useAuth = createAuthStore(withLogout(logout), storage)
      await useAuth.getState().logout()
      expect(useAuth.getState().isAuthenticated).toBe(false)
      expect(await storage.get(STORAGE_KEYS.access)).toBeNull()
    }
  })

  it('sends nothing when there is no refresh token to retire', async () => {
    const logout = jest.fn(async () => ({}))
    const useAuth = createAuthStore(withLogout(logout), createMemoryStorage())
    await useAuth.getState().logout()
    expect(logout).not.toHaveBeenCalled()
  })

  it('hydrate refreshes the cached user in the background and survives a failure', async () => {
    const storage = signedIn()
    const fresh = { ...fakeAuthResponse.user, is_admin: true }
    const useAuth = createAuthStore(withLogout(jest.fn(), async () => fresh), storage)
    await useAuth.getState().hydrate()
    await new Promise((r) => setTimeout(r, 0))
    expect(useAuth.getState().user?.is_admin).toBe(true)
    expect(JSON.parse((await storage.get(STORAGE_KEYS.user))!).is_admin).toBe(true)

    const offline = createAuthStore(withLogout(jest.fn(), async () => { throw new Error('offline') }), signedIn())
    await offline.getState().hydrate()
    await new Promise((r) => setTimeout(r, 0))
    expect(offline.getState().isAuthenticated).toBe(true)
  })
})

describe('auth store register body', () => {
  const sent = async (extra?: { inviteCode?: string; consent?: boolean }) => {
    const register = jest.fn(async () => fakeAuthResponse)
    const client = { authAPI: { login: jest.fn(), register } } as unknown as LyftrClient
    await createAuthStore(client, createMemoryStorage()).getState().register('a@b.co', 'password123', extra)
    return (register.mock.calls[0] as unknown[])[0]
  }

  it('sends only email and password when nothing extra is asked for', async () => {
    expect(await sent()).toEqual({ email: 'a@b.co', password: 'password123' })
    expect(await sent({ inviteCode: '', consent: false })).toEqual({ email: 'a@b.co', password: 'password123' })
  })

  it('sends the invite code and consent when they have a value', async () => {
    expect(await sent({ inviteCode: 'abc', consent: true })).toEqual({
      email: 'a@b.co', password: 'password123', invite_code: 'abc', consent: true,
    })
  })
})

// A token answered by one server must never be kept for, and so sent to, another.
describe('auth store: a sign-in answer after the server was changed', () => {
  const late = (kind: 'login' | 'register') => {
    let address = 'https://one.example.com'
    let answer!: (data: AuthResponse) => void
    const asked = () => new Promise<AuthResponse>((resolve) => { answer = resolve })
    const storage = createMemoryStorage()
    const client = { authAPI: { login: asked, register: asked } } as unknown as LyftrClient
    const useAuth = createAuthStore(client, storage, null, () => address)
    const done = useAuth.getState()[kind]('a@b.co', 'password123')
    return { useAuth, storage, done, answer: () => answer(fakeAuthResponse), move: () => { address = 'https://two.example.com' } }
  }

  it.each(['login', 'register'] as const)('%s: is dropped, with nothing stored', async (kind) => {
    const t = late(kind)
    t.move()
    t.answer()
    await t.done
    expect(t.useAuth.getState()).toMatchObject({ isAuthenticated: false, isLoading: false, user: null, error: null, justRegistered: false })
    for (const key of [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user]) expect(await t.storage.get(key)).toBeNull()
  })

  it('is dropped when the change comes while the answer is being stored', async () => {
    const t = late('login')
    const set = t.storage.set.bind(t.storage)
    t.storage.set = async (key, value) => { t.move(); await set(key, value) }
    t.answer()
    await t.done
    expect(t.useAuth.getState().isAuthenticated).toBe(false)
    expect(await t.storage.get(STORAGE_KEYS.access)).toBeNull()
  })

  it('leaves a newer session alone', async () => {
    const t = late('login')
    t.move()
    // Signed in at the new address while the old answer is still on its way.
    await t.storage.set(STORAGE_KEYS.access, 'newer')
    await t.storage.set(STORAGE_KEYS.user, '{"id":2}')
    t.answer()
    await t.done
    expect(await t.storage.get(STORAGE_KEYS.access)).toBe('newer')
    expect(await t.storage.get(STORAGE_KEYS.user)).toBe('{"id":2}')
  })

  it('lands as ever while the address stays', async () => {
    const t = late('login')
    t.answer()
    await t.done
    expect(t.useAuth.getState().isAuthenticated).toBe(true)
    expect(await t.storage.get(STORAGE_KEYS.access)).toBe('access-123')
  })
})
