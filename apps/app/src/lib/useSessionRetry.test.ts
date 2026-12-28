import { AppState } from 'react-native'
import { act, renderHook } from '@testing-library/react-native'
import { createAuthStore } from '@lyftr/shared'
import { createMemoryStorage } from '@lyftr/shared/src/testing/memoryStorage'

const mockKeys = { locked: true }
const mockKept = createMemoryStorage({ access_token: 't', user: JSON.stringify({ id: 7, email: 'a@lyftr.local' }) })
const mockStore = createAuthStore({
  userAPI: { me: async () => null },
  authAPI: { login: async () => ({ token: 'n', refresh_token: 'r', user: { id: 9, email: 'b@lyftr.local' } }) },
} as never, {
  ...mockKept,
  get: async (key) => { if (mockKeys.locked) throw new Error('User interaction is not allowed'); return mockKept.get(key) },
})
jest.mock('./lyftr', () => ({ get useAuthStore() { return mockStore } }))
const { useSessionRetry } = require('./useSessionRetry') as typeof import('./useSessionRetry')

it('a sign-in that could not be read is read again when the app comes to the front', async () => {
  let tell: (state: string) => void = () => {}
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, cb) => { tell = cb as never; return { remove: () => {} } as never })
  await mockStore.getState().hydrate()
  await renderHook(() => useSessionRetry())
  expect(mockStore.getState()).toMatchObject({ isAuthenticated: false, sessionUnread: true })
  mockKeys.locked = false
  await act(async () => { tell('active') })
  expect(mockStore.getState()).toMatchObject({ isAuthenticated: true, sessionUnread: false, user: { id: 7 } })
  spy.mockRestore()
})

it('a sign-in made while the read is on its way stands', async () => {
  mockKeys.locked = false
  mockStore.setState({ isAuthenticated: false, user: null })
  await mockKept.remove('access_token')
  const reading = mockStore.getState().hydrate()
  await act(async () => { mockStore.setState({ isAuthenticated: true, user: { id: 9 } as never }) })
  await reading
  expect(mockStore.getState()).toMatchObject({ isAuthenticated: true, user: { id: 9 } })
})

describe('the app was already in front when the first read failed', () => {
  const now = AppState.currentState
  const settle = () => new Promise((done) => setTimeout(done, 20))
  let listen: jest.SpyInstance
  beforeEach(async () => {
    listen = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: () => {} } as never)
    AppState.currentState = 'active'
    mockKeys.locked = true
    await mockKept.set('access_token', 't')
    mockStore.setState({ isAuthenticated: false, user: null, sessionUnread: false })
  })
  afterEach(() => { listen.mockRestore(); AppState.currentState = now; mockKeys.locked = false })

  it('it is read again at once', async () => {
    const unlock = mockStore.subscribe((s) => { if (s.sessionUnread) mockKeys.locked = false })
    const view = await renderHook(() => useSessionRetry())
    await act(async () => { await mockStore.getState().hydrate(); await settle() })
    expect(mockStore.getState()).toMatchObject({ isAuthenticated: true, sessionUnread: false })
    unlock()
    await view.unmount()
  })

  it('and only once, when that fails too', async () => {
    const hydrate = mockStore.getState().hydrate
    const counted = jest.fn(hydrate)
    mockStore.setState({ hydrate: counted })
    const view = await renderHook(() => useSessionRetry())
    await act(async () => { await counted(); await settle() })
    expect(counted).toHaveBeenCalledTimes(2)
    expect(mockStore.getState()).toMatchObject({ isAuthenticated: false, sessionUnread: true })
    mockStore.setState({ hydrate })
    await view.unmount()
  })
})
