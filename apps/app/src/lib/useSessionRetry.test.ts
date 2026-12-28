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
