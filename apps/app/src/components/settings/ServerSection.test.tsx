import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { ServerSection } from './ServerSection'
import { useServerStore } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { STORAGE_KEYS } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

const mockProbe = jest.fn()
jest.mock('@lyftr/shared', () => ({
  ...jest.requireActual('@lyftr/shared'),
  testServerConnection: (url: string) => mockProbe(url),
}))

const mockLogout = jest.fn()
const mockAuth = { isAuthenticated: false }
let mockCounts = { waiting: 0, needsFix: 0 }
jest.mock('../../lib/pendingUploads', () => ({
  ...jest.requireActual('../../lib/pendingUploads'),
  useUploadCounts: () => mockCounts,
}))
jest.mock('../../lib/lyftr', () => {
  const actual = jest.requireActual('../../lib/lyftr')
  const { createServerStore } = require('@lyftr/shared')
  const { storage } = require('../../lib/storage')
  return {
    ...actual,
    useServerStore: createServerStore(storage, { defaultServerUrl: 'https://cloud.example.com' }),
    useAuthStore: Object.assign(
      (sel: (s: unknown) => unknown) => sel({ logout: mockLogout, user: null }),
      { getState: () => mockAuth },
    ),
  }
})

const CLOUD = 'https://cloud.example.com'
const OWN = 'https://gym.example.com'
const initial = useServerStore.getState()
const gateOff = () => useServerStore.setState({ cloudOffered: false, defaultServerUrl: '', serverUrl: '', choice: 'self' })
const offerCloud = (extra: Record<string, unknown> = {}) =>
  useServerStore.setState({ cloudOffered: true, defaultServerUrl: CLOUD, serverUrl: CLOUD, choice: 'cloud', lastOwnUrl: '', ...extra })

beforeEach(() => {
  mockProbe.mockReset().mockResolvedValue({ ok: true, info: { name: 'lyftr', version: '1.2' } })
  mockLogout.mockReset().mockResolvedValue(undefined)
  mockAuth.isAuthenticated = false
  mockCounts = { waiting: 0, needsFix: 0 }
})
afterEach(async () => {
  await storage.remove(STORAGE_KEYS.serverUrl)
  useServerStore.setState(initial, true)
})

describe('ServerSection (en-US)', () => {
  it('gate off renders today\'s Server group', async () => {
    gateOff()
    await render(<ServerSection />)
    expect(screen.getByText('Server')).toBeTruthy()
    expect(screen.getByText('Address')).toBeTruthy()
    expect(screen.getByLabelText('Server URL')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Test & save' })).toBeTruthy()
    expect(screen.getByText(/Leave the address blank to use the default/)).toBeTruthy()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
  })

  it('on Cloud there is no address row and no URL field', async () => {
    offerCloud()
    await render(<ServerSection />)
    expect(screen.getByText('Hosting')).toBeTruthy()
    expect(screen.getByText('Your account is on Lyftr Cloud.')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Lyftr Cloud' }).props.accessibilityState.checked).toBe(true)
    expect(screen.queryByText('Address')).toBeNull()
    expect(screen.queryByLabelText('Server URL')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Test & save' })).toBeNull()
  })

  // At 320 an address cut at the end lost its port, the part people get wrong.
  it('shows the whole address, on as many lines as it takes', async () => {
    offerCloud({ choice: 'self', serverUrl: OWN })
    await render(<ServerSection />)
    expect(screen.getByText(OWN).props.numberOfLines).toBeUndefined()
  })

  it('the other tile asks first, and confirm signs out then switches', async () => {
    offerCloud()
    let choiceAtLogout = ''
    mockLogout.mockImplementation(async () => { choiceAtLogout = useServerStore.getState().choice })
    await render(<ServerSection />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Self-hosted' }))
    expect(screen.getByText('Switch to your own server?')).toBeTruthy()
    expect(mockLogout).not.toHaveBeenCalled()
    expect(useServerStore.getState().choice).toBe('cloud')
    expect(screen.getByRole('radio', { name: 'Lyftr Cloud' }).props.accessibilityState.checked).toBe(true)

    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Switch' })) })
    await waitFor(() => expect(useServerStore.getState().choice).toBe('self'))
    expect(mockLogout).toHaveBeenCalledTimes(1)
    expect(choiceAtLogout).toBe('cloud')
  })

  it('a blank save is refused while the cloud is offered', async () => {
    offerCloud({ choice: 'self', serverUrl: OWN })
    await render(<ServerSection />)
    expect(screen.getByText('Address')).toBeTruthy()
    expect(screen.queryByText(/Leave the address blank/)).toBeNull()
    await fireEvent.changeText(screen.getByLabelText('Server URL'), '')
    await fireEvent.press(screen.getByRole('button', { name: 'Test & save' }))
    expect(await screen.findByText('Enter a full URL including http:// or https://')).toBeTruthy()
    expect(useServerStore.getState().serverUrl).toBe(OWN)
    expect(mockProbe).not.toHaveBeenCalled()
  })

  it('confirming a move to Lyftr Cloud names the server, signs out, then forgets it', async () => {
    await useServerStore.getState().setServerUrl(OWN)
    let urlAtLogout = ''
    mockLogout.mockImplementation(async () => { urlAtLogout = useServerStore.getState().serverUrl })
    await render(<ServerSection />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Lyftr Cloud' }))
    expect(screen.getByText("You'll be signed out of gym.example.com. Lyftr Cloud is a separate account; your data stays on your server.")).toBeTruthy()
    expect(mockLogout).not.toHaveBeenCalled()

    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Switch' })) })
    await waitFor(() => expect(useServerStore.getState().choice).toBe('cloud'))
    expect(mockLogout).toHaveBeenCalledTimes(1)
    expect(urlAtLogout).toBe(OWN)
    expect(useServerStore.getState().serverUrl).toBe(CLOUD)
    expect(await storage.get(STORAGE_KEYS.serverUrl)).toBeNull()
  })

  it('Cancel changes nothing', async () => {
    await useServerStore.getState().setServerUrl(OWN)
    await render(<ServerSection />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Lyftr Cloud' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
    expect(mockLogout).not.toHaveBeenCalled()
    expect(useServerStore.getState().choice).toBe('self')
    expect(useServerStore.getState().serverUrl).toBe(OWN)
    expect(await storage.get(STORAGE_KEYS.serverUrl)).toBe(OWN)
  })

  it('uploads still waiting are named in the sheet', async () => {
    offerCloud()
    mockCounts = { waiting: 2, needsFix: 0 }
    await render(<ServerSection />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Self-hosted' }))
    expect(screen.getByText(/2 items haven't uploaded yet/)).toBeTruthy()
  })

  it('typing the cloud address while signed in is refused', async () => {
    await useServerStore.getState().setServerUrl(OWN)
    mockAuth.isAuthenticated = true
    await render(<ServerSection />)
    await fireEvent.changeText(screen.getByLabelText('Server URL'), CLOUD)
    await fireEvent.press(screen.getByRole('button', { name: 'Test & save' }))
    expect(await screen.findByText('Enter a full URL including http:// or https://')).toBeTruthy()
    expect(useServerStore.getState().serverUrl).toBe(OWN)
    expect(useServerStore.getState().choice).toBe('self')
    expect(mockLogout).not.toHaveBeenCalled()
    expect(mockProbe).not.toHaveBeenCalled()
    expect(await storage.get(STORAGE_KEYS.serverUrl)).toBe(OWN)
  })

  it('a failed sign-out keeps the sheet open and says so', async () => {
    offerCloud()
    mockLogout.mockRejectedValue(new Error('offline'))
    await render(<ServerSection />)
    await fireEvent.press(screen.getByRole('radio', { name: 'Self-hosted' }))
    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Switch' })) })
    expect(await screen.findByText("Couldn't sign out. Try again.")).toBeTruthy()
    expect(screen.getByText('Switch to your own server?')).toBeTruthy()
    expect(useServerStore.getState().choice).toBe('cloud')
  })
})
