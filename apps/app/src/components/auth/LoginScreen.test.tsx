import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import Login from '../../../app/(auth)/login'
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
jest.mock('./DemoButton', () => ({ DemoButton: () => null }))

const mockProbe = jest.fn()
const mockLogin = jest.fn()
let mockSignedIn = false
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
      sel({ login: mockLogin, isLoading: false, error: null, clearError: jest.fn(), isAuthenticated: mockSignedIn }),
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
  mockSignedIn = false
  mockLogin.mockReset()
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

  it('says who can help with a forgotten password on an own server, which has no mail', async () => {
    gateOff()
    await render(<Login />)
    expect(screen.getByText('Forgot your password? Whoever runs this server can set a new one.')).toBeTruthy()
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

  // The next thing they do is type a password for this address, so they have to know it did not answer.
  it('what Connect found out stays on the screen when the form comes back', async () => {
    mockProbe.mockResolvedValue({ ok: false, failure: { key: 'errors.unknown' } })
    selfNoUrl()
    await render(<Login />)
    await fireEvent.changeText(screen.getByLabelText('Server URL'), 'http://192.168.1.99:3000')
    await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(screen.getByLabelText('Password')).toBeTruthy())
    expect(await screen.findByText(/^Saved/)).toBeTruthy()
    expect(screen.getByText(/not encrypted|unencrypted|plain/i)).toBeTruthy()
  })

  describe('Sign in with an address typed and not saved', () => {
    const fill = async (address: string) => {
      await fireEvent.changeText(screen.getByLabelText('Server URL'), address)
      await fireEvent.changeText(screen.getByLabelText('Email'), 'a@example.com')
      await fireEvent.changeText(screen.getByLabelText('Password'), 'password123')
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
    }

    it('saves and tests it, then signs in there', async () => {
      gateOff()
      let savedAt = ''
      mockLogin.mockImplementation(async () => { savedAt = useServerStore.getState().serverUrl })
      await render(<Login />)
      await fill(OWN)
      await waitFor(() => expect(mockLogin).toHaveBeenCalledWith('a@example.com', 'password123'))
      expect(savedAt).toBe(OWN)
      expect(mockProbe).toHaveBeenCalledTimes(1)
    })

    it('says so when it does not answer, sends no password, and keeps what was typed', async () => {
      gateOff()
      mockProbe.mockResolvedValue({ ok: false, failure: { key: 'errors.network.brief.unreachable' } })
      await render(<Login />)
      await fill(OWN)
      expect(await screen.findByText("Couldn't connect to that server. Check its address.")).toBeTruthy()
      expect(mockLogin).not.toHaveBeenCalled()
      expect(screen.getByLabelText('Password').props.value).toBe('password123')

      // The address put right: nobody has had the password yet, so it need not be typed again.
      mockProbe.mockResolvedValue({ ok: true, info: { name: 'lyftr', version: '1.2' } })
      await fireEvent.changeText(screen.getByLabelText('Server URL'), 'https://right.example.com')
      await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
      await waitFor(() => expect(mockLogin).toHaveBeenCalledWith('a@example.com', 'password123'))
      expect(useServerStore.getState().serverUrl).toBe('https://right.example.com')
    })

    it.each(['gym.example.com', ''])('asks for a whole address when it is "%s"', async (address) => {
      gateOff()
      await render(<Login />)
      await fill(address)
      expect(await screen.findByText("Enter your server's address, starting with http:// or https://.")).toBeTruthy()
      expect(mockLogin).not.toHaveBeenCalled()
      expect(mockProbe).not.toHaveBeenCalled()
    })

    it('does not carry a password from the server before to the new one', async () => {
      gateOff()
      useServerStore.setState({ serverUrl: 'https://old.example.com' })
      await render(<Login />)
      await openDisclosure()
      await fill(OWN)
      expect(await screen.findByText('The server changed. Enter your password again.')).toBeTruthy()
      expect(screen.getByLabelText('Password').props.value).toBe('')
      expect(useServerStore.getState().serverUrl).toBe(OWN)
      expect(mockLogin).not.toHaveBeenCalled()
    })

    it('tests nothing again when the address is the saved one', async () => {
      gateOff()
      useServerStore.setState({ serverUrl: OWN })
      await render(<Login />)
      await openDisclosure()
      await fill(`${OWN}/`)
      await waitFor(() => expect(mockLogin).toHaveBeenCalled())
      expect(mockProbe).not.toHaveBeenCalled()
    })
  })

  it('with no server saved the address comes before the fields, and stays there once it is', async () => {
    const order = () => {
      const seen = JSON.stringify(screen.toJSON())
      return seen.indexOf('"Server URL"') < seen.indexOf('"Password"')
    }
    gateOff()
    await render(<Login />)
    expect(order()).toBe(true)
    await fireEvent.changeText(screen.getByLabelText('Server URL'), OWN)
    await fireEvent.press(screen.getByText('Test & save'))
    expect(await screen.findByText('Connected to lyftr v1.2')).toBeTruthy()
    expect(order()).toBe(true)
  })

  it('with a server saved the address is folded away under the form', async () => {
    gateOff()
    useServerStore.setState({ serverUrl: OWN })
    await render(<Login />)
    await openDisclosure()
    const seen = JSON.stringify(screen.toJSON())
    expect(seen.indexOf('"Password"')).toBeLessThan(seen.indexOf('"Server URL"'))
  })

  it('a password typed for one address is gone when another is saved', async () => {
    gateOff()
    useServerStore.setState({ serverUrl: OWN })
    await render(<Login />)
    await fireEvent.changeText(screen.getByLabelText('Password'), 'password123')
    await openDisclosure()
    await fireEvent.changeText(screen.getByLabelText('Server URL'), 'https://other.example.com')
    await fireEvent.press(screen.getByText('Test & save'))
    await waitFor(() => expect(useServerStore.getState().serverUrl).toBe('https://other.example.com'))
    expect(screen.getByLabelText('Password').props.value).toBe('')
  })

  it('the server cannot be changed once signed in, while the settings are on their way', async () => {
    mockSignedIn = true
    useServerStore.setState({ cloudOffered: true, defaultServerUrl: CLOUD, serverUrl: OWN, choice: 'self', isHydrated: true })
    await render(<Login />)
    await fireEvent.press(screen.getByText('Using gym.example.com'))
    await fireEvent.press(screen.getByRole('radio', { name: 'Lyftr Cloud' }))
    expect(useServerStore.getState().serverUrl).toBe(OWN)
  })
})
