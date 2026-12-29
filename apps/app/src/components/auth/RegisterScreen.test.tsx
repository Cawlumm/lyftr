import { Linking, TextInput } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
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
jest.mock('./ServerChoice', () => {
  const { Pressable } = require('react-native')
  return { ServerChoice: ({ onChange, locked }: any) => <Pressable testID="server-choice" onPress={onChange} accessibilityState={{ disabled: !!locked }} /> }
})
// Counts how often it is made: what Connect found out is lost with every new one.
const mockMade = jest.fn()
jest.mock('./ServerDisclosure', () => ({
  useServerFirst: () => false,
  ServerDisclosure: ({ children }: any) => {
    require('react').useEffect(() => { mockMade() }, [])
    return <>{children}</>
  },
}))
jest.mock('../authui', () => {
  const { Text, TextInput, View } = require('react-native')
  return {
    Footer: ({ children }: any) => <View>{children}</View>,
    AuthLink: ({ children }: any) => <Text>{children}</Text>,
    AuthPill: ({ children }: any) => <Text>{children}</Text>,
    AuthError: ({ message }: any) => <Text>{message}</Text>,
    AuthField: ({ label, error, password, ...rest }: any) => <View><TextInput accessibilityLabel={label} {...rest} />{error ? <Text>{error}</Text> : null}</View>,
  }
})

let mockInfo: Record<string, unknown> | null = null
const mockSubs = new Set<() => void>()
const setInfo = (next: Record<string, unknown> | null) => { mockInfo = next; mockSubs.forEach((f) => f()) }
const mockRefresh = jest.fn()
const mockRegister = jest.fn()
let mockError: unknown = null
let mockSignedIn = false
jest.mock('../../lib/lyftr', () => ({
  ...jest.requireActual('../../lib/lyftr'),
  useServerInfo: () => {
    const { useSyncExternalStore } = require('react')
    return useSyncExternalStore((cb: () => void) => { mockSubs.add(cb); return () => { mockSubs.delete(cb) } }, () => mockInfo)
  },
  refreshServerInfo: () => mockRefresh(),
  useAuthStore: (sel: (s: unknown) => unknown) =>
    sel({ register: mockRegister, isLoading: false, error: mockError, clearError: jest.fn(), isAuthenticated: mockSignedIn }),
  useThemeStore: (sel: (s: unknown) => unknown) => sel({ mode: 'light', toggle: jest.fn(), setMode: jest.fn() }),
}))

const TERMS = 'https://example.com/terms'
const PRIVACY = 'https://example.com/privacy'
const base = { name: 'lyftr', version: '1.0.0' }

beforeEach(() => {
  mockSignedIn = false
  mockMade.mockClear()
  mockInfo = null
  mockRefresh.mockReset().mockResolvedValue(undefined)
  mockError = null
  mockRegister.mockReset().mockResolvedValue(undefined)
})

async function fillAccount() {
  await fireEvent.changeText(screen.getByLabelText('Email'), 'a@example.com')
  await fireEvent.changeText(screen.getByLabelText('Password'), 'password123')
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), 'password123')
}
const submit = () => screen.getByRole('button', { name: 'Create account' })

describe('RegisterScreen (en-US)', () => {
  it('shows no invite or consent on a self-hosted server', async () => {
    mockInfo = { ...base, registration_open: true }
    await render(<RegisterScreen />)
    expect(screen.queryByLabelText('Invite code')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('sends nothing extra on a plain server', async () => {
    await render(<RegisterScreen />)
    await fillAccount()
    await fireEvent.press(submit())
    await waitFor(() => expect(mockRegister).toHaveBeenCalled())
    expect(mockRegister).toHaveBeenCalledWith('a@example.com', 'password123', { inviteCode: undefined, consent: undefined })
  })

  // A dead button says nothing about why. It stays live and goes to what is missing.
  it('goes to the first field still missing when Create account is pressed too soon', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus').mockImplementation(() => {})
    const went = () => (focus.mock.contexts.at(-1) as unknown as { props: { id: string } }).props.id
    await render(<RegisterScreen />)
    expect(submit().props.accessibilityState.disabled).toBe(false)
    await fireEvent.press(submit())
    expect(went()).toBe('email')
    await fireEvent.changeText(screen.getByLabelText('Email'), 'a@example.com')
    await fireEvent.press(submit())
    expect(went()).toBe('password')
    await fireEvent.changeText(screen.getByLabelText('Password'), 'password123')
    await fireEvent.press(submit())
    expect(went()).toBe('password-confirm')
    expect(mockRegister).not.toHaveBeenCalled()
    focus.mockRestore()
  })

  it('asks for an invite code, and says so instead of sending without one', async () => {
    mockInfo = { ...base, invite_required: true }
    await render(<RegisterScreen />)
    await fillAccount()
    expect(submit().props.accessibilityState.disabled).toBe(false)
    await fireEvent.press(submit())
    expect(mockRegister).not.toHaveBeenCalled()
    expect(screen.getByText('Enter your invite code')).toBeTruthy()
    await fireEvent.changeText(screen.getByLabelText('Invite code'), '  my-invite-code-123  ')
    expect(screen.queryByText('Enter your invite code')).toBeNull()
    await fireEvent.press(submit())
    await waitFor(() => expect(mockRegister).toHaveBeenCalled())
    expect(mockRegister.mock.calls[0][2]).toEqual({ inviteCode: 'my-invite-code-123', consent: undefined })
  })

  it('blocks submit until consent is ticked', async () => {
    mockInfo = { ...base, terms_url: TERMS, privacy_url: PRIVACY }
    await render(<RegisterScreen />)
    await fillAccount()
    const box = screen.getByRole('checkbox')
    expect(box.props.accessibilityState.checked).toBe(false)
    // Live, and it says why nothing was sent: a disabled button with no reason is a dead end.
    expect(submit().props.accessibilityState.disabled).toBe(false)
    await fireEvent.press(submit())
    expect(mockRegister).not.toHaveBeenCalled()
    const reason = 'You need to agree to the Terms and Privacy policy to create an account.'
    expect(screen.getByText(reason)).toBeTruthy()

    await fireEvent.press(box)
    expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(true)
    expect(screen.queryByText(reason)).toBeNull()
    await fireEvent.press(submit())
    await waitFor(() => expect(mockRegister).toHaveBeenCalled())
    expect(mockRegister.mock.calls[0][2]).toEqual({ inviteCode: undefined, consent: true })
  })

  it('changing the choice empties both password fields', async () => {
    await render(<RegisterScreen />)
    await fillAccount()
    expect(screen.getByLabelText('Password').props.value).toBe('password123')
    await fireEvent.press(screen.getByTestId('server-choice'))
    expect(screen.getByLabelText('Password').props.value).toBe('')
    expect(screen.getByLabelText('Confirm password').props.value).toBe('')
    expect(screen.getByLabelText('Email').props.value).toBe('a@example.com')
  })

  it('another address empties both password fields too', async () => {
    const before = useServerStore.getState().serverUrl
    await render(<RegisterScreen />)
    await fillAccount()
    await act(async () => { useServerStore.setState({ serverUrl: 'https://other.example.com' }) })
    expect(screen.getByLabelText('Password').props.value).toBe('')
    expect(screen.getByLabelText('Confirm password').props.value).toBe('')
    await act(async () => { useServerStore.setState({ serverUrl: before }) })
  })

  it('keeps one server choice through the address step, the form and a closed server', async () => {
    const before = useServerStore.getState()
    const CLOUD = 'https://cloud.example.com'
    useServerStore.setState({ cloudOffered: true, defaultServerUrl: CLOUD, serverUrl: CLOUD, choice: 'self' })
    await render(<RegisterScreen />)
    expect(screen.queryByLabelText('Password')).toBeNull()
    await act(async () => { useServerStore.setState({ serverUrl: 'https://gym.example.com' }) })
    expect(screen.getByLabelText('Password')).toBeTruthy()
    await act(async () => { setInfo({ ...base, registration_open: false }) })
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(mockMade).toHaveBeenCalledTimes(1)
    await act(async () => { useServerStore.setState(before, true) })
  })

  it('locks the server choice once signed in, while the settings are on their way', async () => {
    mockSignedIn = true
    await render(<RegisterScreen />)
    expect(screen.getByTestId('server-choice').props.accessibilityState).toEqual({ disabled: true })
  })

  it('a server switch unticks the box and empties the invite code', async () => {
    mockInfo = { ...base, invite_required: true, terms_url: TERMS, privacy_url: PRIVACY }
    await render(<RegisterScreen />)
    await fireEvent.changeText(screen.getByLabelText('Invite code'), 'my-invite-code-123')
    await fireEvent.press(screen.getByRole('checkbox'))
    expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(true)

    await act(async () => { useServerStore.setState({ serverUrl: 'https://other.example.com' }) })
    expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(false)
    expect(screen.getByLabelText('Invite code').props.value).toBe('')
    await act(async () => { useServerStore.setState({ serverUrl: '' }) })
  })

  it('new terms from the same server untick the box', async () => {
    mockInfo = { ...base, terms_url: TERMS, privacy_url: PRIVACY }
    await render(<RegisterScreen />)
    await fireEvent.press(screen.getByRole('checkbox'))
    await act(async () => { setInfo({ ...base, terms_url: 'https://example.com/terms-v2', privacy_url: PRIVACY }) })
    expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(false)
  })

  it('opens a terms link without toggling the box', async () => {
    mockInfo = { ...base, terms_url: TERMS, privacy_url: PRIVACY }
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never)
    await render(<RegisterScreen />)
    await fireEvent.press(screen.getByText('Terms'), { stopPropagation: jest.fn() })
    expect(open).toHaveBeenCalledWith(TERMS)
    await fireEvent.press(screen.getByText('Privacy policy'), { stopPropagation: jest.fn() })
    expect(open).toHaveBeenCalledWith(PRIVACY)
    expect(screen.getByRole('checkbox').props.accessibilityState.checked).toBe(false)
    open.mockRestore()
  })

  it('shows neither control for half a terms pair', async () => {
    mockInfo = { ...base, terms_url: TERMS }
    await render(<RegisterScreen />)
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('a consent refusal on a stale cache shows the checkbox', async () => {
    mockInfo = { ...base }
    mockRegister.mockRejectedValueOnce({ response: { data: { code: 'CONSENT_REQUIRED', error: 'x' } } })
    mockRefresh.mockImplementation(async () => { setInfo({ ...base, terms_url: TERMS, privacy_url: PRIVACY }) })
    await render(<RegisterScreen />)
    await fillAccount()
    expect(screen.queryByRole('checkbox')).toBeNull()
    await fireEvent.press(submit())
    expect(await screen.findByRole('checkbox')).toBeTruthy()
    expect(mockRefresh).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Terms')).toBeTruthy()
    expect(screen.getByLabelText('Email').props.value).toBe('a@example.com')
  })

  it('an invite refusal on a stale cache re-probes and keeps the typed fields', async () => {
    mockInfo = { ...base }
    mockRegister.mockRejectedValueOnce({ response: { data: { code: 'INVITE_CODE_INVALID', error: 'x' } } })
    mockRefresh.mockImplementation(async () => { setInfo({ ...base, invite_required: true }) })
    await render(<RegisterScreen />)
    await fillAccount()
    await fireEvent.press(submit())
    expect(await screen.findByLabelText('Invite code')).toBeTruthy()
    expect(mockRefresh).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Email').props.value).toBe('a@example.com')
  })

  it('does not re-probe when the control was already shown', async () => {
    mockInfo = { ...base, terms_url: TERMS, privacy_url: PRIVACY }
    mockRegister.mockRejectedValueOnce({ response: { data: { code: 'CONSENT_REQUIRED', error: 'x' } } })
    await render(<RegisterScreen />)
    await fillAccount()
    await fireEvent.press(screen.getByRole('checkbox'))
    await fireEvent.press(submit())
    await waitFor(() => expect(mockRegister).toHaveBeenCalled())
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('puts the invite field on screen when a stale /info never asked for one', async () => {
    mockInfo = { ...base }
    mockRegister.mockRejectedValue({ response: { data: { code: 'INVITE_CODE_INVALID', error: 'x' } } })
    await render(<RegisterScreen />)
    await fillAccount()
    await fireEvent.press(submit())
    expect(await screen.findByLabelText('Invite code')).toBeTruthy()
    expect(screen.getByLabelText('Email').props.value).toBe('a@example.com')
  })

  it('no credentials are rendered in the URL step', async () => {
    mockInfo = { ...base, invite_required: true, terms_url: TERMS, privacy_url: PRIVACY }
    await act(async () => {
      useServerStore.setState({ cloudOffered: true, defaultServerUrl: 'https://cloud.example.com', serverUrl: 'https://cloud.example.com', choice: 'self' })
    })
    await render(<RegisterScreen />)
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.queryByLabelText('Password')).toBeNull()
    expect(screen.queryByLabelText('Invite code')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull()
    expect(screen.getByText('Sign in')).toBeTruthy()
    expect(screen.getByTestId('server-choice')).toBeTruthy()
    await act(async () => { useServerStore.setState({ cloudOffered: false, defaultServerUrl: '', serverUrl: '', choice: 'self' }) })
  })
})
