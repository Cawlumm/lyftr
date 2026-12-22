import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ServerChoice } from './ServerChoice'
import { useServerStore } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { STORAGE_KEYS } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const mockProbe = jest.fn()
jest.mock('@lyftr/shared', () => ({
  ...jest.requireActual('@lyftr/shared'),
  testServerConnection: (url: string) => mockProbe(url),
}))

jest.mock('../../lib/lyftr', () => {
  const actual = jest.requireActual('../../lib/lyftr')
  const { createServerStore } = require('@lyftr/shared')
  const { storage } = require('../../lib/storage')
  return { ...actual, useServerStore: createServerStore(storage, { defaultServerUrl: 'https://cloud.example.com' }) }
})

const CLOUD = 'https://cloud.example.com'
const initial = useServerStore.getState()
const gateOff = () => useServerStore.setState({ cloudOffered: false, defaultServerUrl: '', serverUrl: '', choice: 'self' })
const offerCloud = (extra: Record<string, unknown> = {}) =>
  useServerStore.setState({ cloudOffered: true, defaultServerUrl: CLOUD, serverUrl: CLOUD, choice: 'cloud', lastOwnUrl: '', ...extra })

beforeEach(() => {
  mockProbe.mockReset().mockResolvedValue({ ok: true, info: { name: 'lyftr', version: '1.2' } })
})
afterEach(() => {
  useServerStore.setState(initial, true)
})

describe('ServerChoice (en-US)', () => {
  it('with no cloud address it is the address form and no radios', async () => {
    gateOff()
    await render(<ServerChoice />)
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.getByLabelText('Server URL')).toBeTruthy()
    expect(screen.getByText('Test & save')).toBeTruthy()
  })

  it('Cloud chosen renders no URL field', async () => {
    offerCloud()
    await render(<ServerChoice />)
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(screen.getByRole('radio', { name: 'Lyftr Cloud' }).props.accessibilityState.checked).toBe(true)
    expect(screen.getByText('Hosted for you. Nothing to set up.')).toBeTruthy()
    expect(screen.queryByLabelText('Server URL')).toBeNull()
  })

  it('Self-hosted with nothing saved shows only the URL step', async () => {
    offerCloud()
    await render(<ServerChoice />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Self-hosted' }))
    expect(screen.getByText('Enter the address of the Lyftr server you run.')).toBeTruthy()
    expect(screen.getByLabelText('Server URL')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
    expect(useServerStore.getState().serverUrl).toBe(CLOUD)
  })

  it('Connect saves, and says what it found', async () => {
    offerCloud({ choice: 'self' })
    await render(<ServerChoice />)
    await fireEvent.changeText(screen.getByLabelText('Server URL'), 'https://gym.example.com')
    await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(screen.getByText('Connected to lyftr v1.2')).toBeTruthy())
    expect(useServerStore.getState().serverUrl).toBe('https://gym.example.com')
    expect(mockProbe).toHaveBeenCalledWith('https://gym.example.com')
    expect(screen.getByLabelText('Server URL').props.value).toBe('https://gym.example.com')
  })

  it('an empty Connect says what to do', async () => {
    offerCloud({ choice: 'self' })
    await render(<ServerChoice />)
    await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('Enter your server\'s address, or choose Lyftr Cloud.')).toBeTruthy()
    expect(mockProbe).not.toHaveBeenCalled()
    expect(useServerStore.getState().serverUrl).toBe(CLOUD)
  })

  it('typing the cloud address on the sign-in sheet is choosing Cloud', async () => {
    offerCloud({ choice: 'self' })
    await render(<ServerChoice />)
    await fireEvent.changeText(screen.getByLabelText('Server URL'), CLOUD)
    await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(useServerStore.getState().choice).toBe('cloud'))
    expect(useServerStore.getState().serverUrl).toBe(CLOUD)
    expect(await storage.get(STORAGE_KEYS.serverUrl)).toBeNull()
  })

  it('tapping Cloud clears the stored server', async () => {
    offerCloud({ choice: 'self', serverUrl: 'https://gym.example.com' })
    const onChange = jest.fn()
    await render(<ServerChoice onChange={onChange} />)
    await act(async () => { await fireEvent.press(screen.getByRole('radio', { name: 'Lyftr Cloud' })) })
    expect(useServerStore.getState().serverUrl).toBe(CLOUD)
    expect(useServerStore.getState().choice).toBe('cloud')
    expect(useServerStore.getState().lastOwnUrl).toBe('https://gym.example.com')
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('locked, nothing in it can change the server', async () => {
    offerCloud({ choice: 'self', serverUrl: 'https://gym.example.com' })
    await render(<ServerChoice locked />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Lyftr Cloud' }))
    await fireEvent.changeText(screen.getByLabelText('Server URL'), 'https://other.example.com')
    await fireEvent.press(screen.getByText('Test & save'))
    await act(async () => {})
    expect(useServerStore.getState()).toMatchObject({ choice: 'self', serverUrl: 'https://gym.example.com' })
    expect(mockProbe).not.toHaveBeenCalled()
  })
})
