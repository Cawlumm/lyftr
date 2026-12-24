import { Platform } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { client, useAuthStore, useServerStore } from '../../lib/lyftr'
import { DemoButton, DEMO_EMAIL, DEMO_PASSWORD, DEMO_URL } from './DemoButton'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-secure-store', () => {
  const kept = new Map<string, string>()
  return {
    getItemAsync: async (k: string) => kept.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { kept.set(k, v) },
    deleteItemAsync: async (k: string) => { kept.delete(k) },
  }
})
const mockProbe = jest.fn()
jest.mock('@lyftr/shared', () => ({
  ...jest.requireActual('@lyftr/shared'),
  testServerConnection: (url: string) => mockProbe(url),
  useTranslation: () => ({ t: (k: string) => k }),
}))
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os })
const realOS = Platform.OS
const OWN = 'https://lifts.example.org'
const press = () => fireEvent.press(screen.getByRole('button'))
const signIn = (email: string, password: string) => useAuthStore.getState().login(email, password)
const demoAnswers = { ok: true, info: { name: 'lyftr', version: 'v1.0.0', demo_mode: true } }

beforeEach(async () => {
  mockProbe.mockReset().mockResolvedValue(demoAnswers)
  await AsyncStorage.clear()
  useAuthStore.setState({ user: null, isAuthenticated: false, isHydrated: true, isLoading: false, error: null })
  useServerStore.setState({ demo: false, homeUrl: '', serverUrl: '', isHydrated: false })
  await useServerStore.getState().setServerUrl(OWN)
  await useServerStore.getState().hydrate()
})
afterEach(async () => {
  await act(async () => { await useAuthStore.getState().logout() })
  setOS(realOS)
  jest.restoreAllMocks()
})

const answers = () => {
  jest.spyOn(client.authAPI, 'login').mockResolvedValue({ token: 'a', refresh_token: 'r', user: { id: 1, email: DEMO_EMAIL } } as never)
  jest.spyOn(client.authAPI, 'logout').mockResolvedValue(undefined as never)
  jest.spyOn(client.userAPI, 'me').mockResolvedValue({ id: 1, email: DEMO_EMAIL } as never)
}

describe('DemoButton in the phone app', () => {
  it.each(['android', 'ios'])('signs in to the demo inside the app on %s, and signing out goes back', async (os) => {
    setOS(os)
    answers()
    await render(<DemoButton demoEnabled={false} signIn={signIn} onFailed={jest.fn()} />)
    expect(screen.getByText('auth.login.demoHintApp')).toBeTruthy()

    await press()
    await waitFor(() => expect(useAuthStore.getState().isAuthenticated).toBe(true))
    expect(mockProbe).toHaveBeenCalledWith(DEMO_URL)
    expect(client.authAPI.login).toHaveBeenCalledWith({ email: DEMO_EMAIL, password: DEMO_PASSWORD })
    expect(useServerStore.getState()).toMatchObject({ demo: true, serverUrl: DEMO_URL })
    // The person's own address is never written over.
    expect(await AsyncStorage.getItem('server_url')).toBe(OWN)

    await act(async () => { await useAuthStore.getState().logout() })
    await waitFor(() => expect(useServerStore.getState()).toMatchObject({ demo: false, serverUrl: OWN }))
    expect(await AsyncStorage.getItem('demo')).toBeNull()
  })

  it('an unreachable demo is said, and nothing moves', async () => {
    mockProbe.mockResolvedValue({ ok: false, failure: { key: 'server.test.unreachable' } })
    const login = jest.spyOn(client.authAPI, 'login')
    const onFailed = jest.fn()
    await render(<DemoButton demoEnabled={false} signIn={signIn} onFailed={onFailed} />)
    await press()
    await waitFor(() => expect(onFailed).toHaveBeenLastCalledWith({ key: 'auth.login.demoUnreachable' }))
    expect(login).not.toHaveBeenCalled()
    expect(useServerStore.getState()).toMatchObject({ demo: false, serverUrl: OWN })
    expect(await AsyncStorage.getItem('demo')).toBeNull()
  })

  it('a refused sign-in goes back to the server used before', async () => {
    const refused = new Error('429')
    jest.spyOn(client.authAPI, 'login').mockRejectedValue(refused)
    const onFailed = jest.fn()
    await render(<DemoButton demoEnabled={false} signIn={signIn} onFailed={onFailed} />)
    await press()
    await waitFor(() => expect(onFailed).toHaveBeenLastCalledWith({ key: 'auth.login.demoFailed', cause: refused }))
    expect(useServerStore.getState()).toMatchObject({ demo: false, serverUrl: OWN })
    expect(useAuthStore.getState().error).toBeNull()
  })

  it('does not send the demo sign-in if the phone was chosen while the demo was being entered', async () => {
    const login = jest.spyOn(client.authAPI, 'login')
    // The next write is the demo's mark: the phone is chosen while it is being stored.
    const setItem = jest.mocked(AsyncStorage.setItem)
    const write = setItem.getMockImplementation()!
    setItem.mockImplementationOnce((key, value) => {
      useServerStore.getState().enterPhone()
      return write(key, value)
    })
    await render(<DemoButton demoEnabled={false} signIn={signIn} onFailed={jest.fn()} />)
    await press()
    await act(async () => {})
    expect(login).not.toHaveBeenCalled()
    expect(useServerStore.getState()).toMatchObject({ demo: false, phone: true, homeUrl: OWN })
    useServerStore.getState().leavePhone()
  })

  it('leaves alone a sign-in that started while the demo was being reached', async () => {
    mockProbe.mockImplementation(async () => { useAuthStore.setState({ isLoading: true }); return demoAnswers })
    const login = jest.spyOn(client.authAPI, 'login')
    await render(<DemoButton demoEnabled={false} signIn={signIn} onFailed={jest.fn()} />)
    await press()
    await act(async () => {})
    expect(login).not.toHaveBeenCalled()
    expect(useServerStore.getState().serverUrl).toBe(OWN)
    useAuthStore.setState({ isLoading: false })
  })
})

it('a start with the demo left over and no session goes back to the server used before', async () => {
  await useServerStore.getState().enterDemo()
  useServerStore.setState({ isHydrated: false })
  await useServerStore.getState().hydrate()
  await waitFor(() => expect(useServerStore.getState()).toMatchObject({ demo: false, serverUrl: OWN }))
})

describe('DemoButton on web', () => {
  beforeEach(() => setOS('web'))

  it('signs in to the current server, without moving anywhere', async () => {
    const sign = jest.fn().mockResolvedValue(undefined)
    await render(<DemoButton demoEnabled signIn={sign} onFailed={jest.fn()} />)
    expect(screen.getByText('auth.login.demoHint')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: /auth\.login\.demo/ }))
    expect(sign).toHaveBeenCalledWith(DEMO_EMAIL, DEMO_PASSWORD)
    expect(mockProbe).not.toHaveBeenCalled()
    expect(useServerStore.getState().serverUrl).toBe(OWN)
  })

  it('ignores a second press while the first sign-in is pending', async () => {
    let finish!: () => void
    const sign = jest.fn(() => new Promise<void>((resolve) => { finish = resolve }))
    await render(<DemoButton demoEnabled signIn={sign} onFailed={jest.fn()} />)
    await press()
    await press()
    expect(sign).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
    await press()
    expect(sign).toHaveBeenCalledTimes(2)
  })

  it('reports a failed sign-in', async () => {
    const err = new Error('401')
    const onFailed = jest.fn()
    await render(<DemoButton demoEnabled signIn={jest.fn().mockRejectedValue(err)} onFailed={onFailed} />)
    await press()
    expect(onFailed).toHaveBeenLastCalledWith({ key: 'auth.login.demoFailed', cause: err })
  })

  it('is absent when the server has no demo account', async () => {
    await render(<DemoButton demoEnabled={false} signIn={jest.fn()} onFailed={jest.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
