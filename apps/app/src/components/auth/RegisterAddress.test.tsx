import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { RegisterScreen } from './RegisterScreen'
import { useServerStore } from '../../lib/lyftr'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => {
  const { Text } = require('react-native')
  return { Link: ({ children }: any) => <Text>{children}</Text>, useFocusEffect: () => {} }
})
jest.mock('../AuthScaffold', () => {
  const { View } = require('react-native')
  return { AuthScaffold: ({ children }: any) => <View>{children}</View> }
})

const mockProbe = jest.fn()
const mockRegister = jest.fn()
jest.mock('@lyftr/shared', () => ({
  ...jest.requireActual('@lyftr/shared'),
  testServerConnection: (url: string) => mockProbe(url),
}))
jest.mock('../../lib/lyftr', () => {
  const actual = jest.requireActual('../../lib/lyftr')
  const { createServerStore, useServerInfoFor } = require('@lyftr/shared')
  const { storage } = require('../../lib/storage')
  const useServerStore = createServerStore(storage, {})
  return {
    ...actual,
    useServerStore,
    useServerInfo: () => useServerInfoFor(useServerStore((s: { serverUrl: string }) => s.serverUrl), (url: string) => mockProbe(url)),
    useAuthStore: (sel: (s: unknown) => unknown) =>
      sel({ register: mockRegister, isLoading: false, error: null, clearError: jest.fn(), isAuthenticated: false }),
    useThemeStore: (sel: (s: unknown) => unknown) => sel({ mode: 'light', toggle: jest.fn(), setMode: jest.fn() }),
  }
})

const info = { name: 'lyftr', version: '1.2', registration_open: true }
// Each test has a server of its own: what /info said is remembered by address.
let n = 0
let own = ''
const answers = (more: object = {}) =>
  mockProbe.mockImplementation(async (url: string) => (url === own
    ? { ok: true, info: { ...info, ...more } }
    : { ok: false, failure: { key: 'errors.network.brief.unreachable' } }))

beforeEach(() => {
  own = `https://gym${++n}.example.com`
  mockRegister.mockReset().mockResolvedValue(true)
  mockProbe.mockReset()
  answers()
  useServerStore.setState({ serverUrl: '', isHydrated: true })
})

const press = () => fireEvent.press(screen.getByRole('button', { name: 'Create account' }))
const fill = async (address: string) => {
  await fireEvent.changeText(screen.getByLabelText('Server URL'), address)
  await fireEvent.changeText(screen.getByLabelText('Email'), 'a@example.com')
  await fireEvent.changeText(screen.getByLabelText('Password'), 'password123')
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), 'password123')
  await press()
}

describe('Create account with an address typed and not saved', () => {
  it('saves and tests it, then makes the account there', async () => {
    let savedAt = ''
    mockRegister.mockImplementation(async () => { savedAt = useServerStore.getState().serverUrl; return true })
    await render(<RegisterScreen />)
    await fill(own)
    await waitFor(() => expect(mockRegister).toHaveBeenCalledWith('a@example.com', 'password123', expect.anything()))
    expect(savedAt).toBe(own)
  })

  it('one that does not answer gets nothing; put right, it goes on with what was typed', async () => {
    await render(<RegisterScreen />)
    await fill('https://wrong.example.com')
    expect(await screen.findByText("Couldn't connect to that server. Check its address.")).toBeTruthy()
    expect(mockRegister).not.toHaveBeenCalled()
    await fireEvent.changeText(screen.getByLabelText('Server URL'), own)
    await press()
    await waitFor(() => expect(mockRegister).toHaveBeenCalledWith('a@example.com', 'password123', expect.anything()))
  })

  it.each(['gym.example.com', ''])('asks for a whole address when it is "%s"', async (address) => {
    await render(<RegisterScreen />)
    await fill(address)
    expect(await screen.findByText("Enter your server's address, starting with http:// or https://.")).toBeTruthy()
    expect(mockRegister).not.toHaveBeenCalled()
  })

  it('does not carry a password from the server before to the new one', async () => {
    useServerStore.setState({ serverUrl: 'https://old.example.com' })
    await render(<RegisterScreen />)
    await fireEvent.press(screen.getByRole('button', { name: /server/i }))
    await fill(own)
    expect(await screen.findByText('The server changed. Enter your password again.')).toBeTruthy()
    expect(screen.getByLabelText('Password').props.value).toBe('')
    expect(screen.getByLabelText('Confirm password').props.value).toBe('')
    expect(useServerStore.getState().serverUrl).toBe(own)
    expect(mockRegister).not.toHaveBeenCalled()
  })

  it.each([
    ['an invite code', { invite_required: true }, () => screen.findByLabelText('Invite code')],
    ['an agreement', { consent_required: true, terms_url: 'https://e.com/t', privacy_url: 'https://e.com/p' }, () => screen.findByRole('checkbox')],
    ['no new accounts', { registration_open: false }, () => screen.findByText('Back to sign in')],
  ])('stops where the server wants %s, and shows it', async (_what, more, shown) => {
    answers(more)
    await render(<RegisterScreen />)
    await fill(own)
    expect(await shown()).toBeTruthy()
    expect(mockRegister).not.toHaveBeenCalled()
  })
})
