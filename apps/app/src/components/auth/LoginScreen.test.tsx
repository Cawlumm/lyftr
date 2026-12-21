import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import Login from '../../../app/(auth)/login'
import { useServerStore } from '../../lib/lyftr'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => {
  const { Text } = require('react-native')
  return { Link: ({ children }: any) => <Text>{children}</Text> }
})
jest.mock('../AuthScaffold', () => {
  const { View } = require('react-native')
  return { AuthScaffold: ({ children }: any) => <View>{children}</View> }
})
jest.mock('./DemoButton', () => ({ DemoButton: () => null }))

const mockProbe = jest.fn()
jest.mock('@lyftr/shared', () => ({
  ...jest.requireActual('@lyftr/shared'),
  testServerConnection: (url: string) => mockProbe(url),
}))

jest.mock('../../lib/lyftr', () => {
  const actual = jest.requireActual('../../lib/lyftr')
  const { createServerStore } = require('@lyftr/shared')
  const { storage } = require('../../lib/storage')
  return {
    ...actual,
    useServerStore: createServerStore(storage, { defaultServerUrl: 'https://cloud.example.com' }),
    useServerInfo: () => null,
    useAuthStore: (sel: (s: unknown) => unknown) =>
      sel({ login: jest.fn(), isLoading: false, error: null, clearError: jest.fn(), isAuthenticated: false }),
    useThemeStore: (sel: (s: unknown) => unknown) => sel({ mode: 'light', toggle: jest.fn(), setMode: jest.fn() }),
  }
})

const CLOUD = 'https://cloud.example.com'
const OWN = 'https://gym.example.com'
const initial = useServerStore.getState()
const gateOff = () => useServerStore.setState({ cloudOffered: false, defaultServerUrl: '', serverUrl: '', choice: 'self', isHydrated: true })
const offerCloud = () =>
  useServerStore.setState({ cloudOffered: true, defaultServerUrl: CLOUD, serverUrl: CLOUD, choice: 'cloud', lastOwnUrl: '' })

beforeEach(() => {
  mockProbe.mockReset().mockResolvedValue({ ok: true, info: { name: 'lyftr', version: '1.2' } })
})
afterEach(() => {
  useServerStore.setState(initial, true)
})

const openDisclosure = async () => fireEvent.press(screen.getByRole('button', { name: /server/i }))
const selfNoUrl = () =>
  useServerStore.setState({ cloudOffered: true, defaultServerUrl: CLOUD, serverUrl: CLOUD, choice: 'self', lastOwnUrl: '', isHydrated: true })

describe('Login screen (en-US)', () => {
  it('Cloud chosen shows the form and no server row until the disclosure is opened', async () => {
    offerCloud()
    await render(<Login />)
    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(screen.queryByLabelText('Server URL')).toBeNull()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    await openDisclosure()
    expect(screen.getAllByRole('radio')).toHaveLength(2)
  })

  it('Self-hosted with no URL saved shows the disclosure open and no credential field', async () => {
    selfNoUrl()
    await render(<Login />)
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
    expect(screen.getByLabelText('Server URL')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
    expect(screen.getByText('Create account')).toBeTruthy()
  })

  it('no credentials are rendered in the URL step reached from the radios', async () => {
    offerCloud()
    await render(<Login />)
    await openDisclosure()
    await fireEvent.press(screen.getByRole('radio', { name: 'Self-hosted' }))
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(screen.getByLabelText('Server URL')).toBeTruthy()
  })

  it('a password typed under Cloud is gone after choosing Self-hosted and connecting; the email stays', async () => {
    offerCloud()
    await render(<Login />)
    await fireEvent.changeText(screen.getByLabelText('Email'), 'a@example.com')
    await fireEvent.changeText(screen.getByLabelText('Password'), 'password123')
    await openDisclosure()
    await fireEvent.press(screen.getByRole('radio', { name: 'Self-hosted' }))
    await fireEvent.changeText(screen.getByLabelText('Server URL'), OWN)
    await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(screen.getByLabelText('Email')).toBeTruthy())
    expect(screen.getByLabelText('Email').props.value).toBe('a@example.com')
    expect(screen.getByLabelText('Password').props.value).toBe('')
    expect(useServerStore.getState().serverUrl).toBe(OWN)
  })

  it('with no cloud address and nothing saved the disclosure is open on native, with the form and no radios', async () => {
    gateOff()
    await render(<Login />)
    expect(screen.getByText('Server settings')).toBeTruthy()
    expect(screen.getByLabelText('Server URL')).toBeTruthy()
    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
  })
})
