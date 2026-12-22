import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type FoodOutboxEntry, type WeightOutboxEntry } from '@lyftr/shared'
import { PendingLogRow } from './PendingLogRow'
import { useAuthStore, useLogOutbox, useServerStore, useSettingsStore } from '../../lib/lyftr'
import { countUploads, useUploadCounts } from '../../lib/pendingUploads'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('../../lib/lyftr', () => ({
  ...jest.requireActual('../../lib/lyftr'),
  useServerInfo: () => ({ name: 'Lyftr', version: 'x', log_client_id: true }),
}))

const food = (over: Partial<FoodOutboxEntry> = {}): FoodOutboxEntry => ({
  kind: 'food.log',
  client_id: 'f1',
  user_id: 7,
  server_url: '',
  payload: { name: 'Oats', meal: 'breakfast', calories: 300, protein: 10, carbs: 54, fat: 6, servings: 1, logged_at: '2026-12-09T12:00:00.000Z', logged_on: '2026-12-09', client_id: 'f1' },
  queued_at: '2026-12-09T12:01:00.000Z',
  attempts: 1,
  state: 'pending',
  ...over,
})

const weight = (over: Partial<WeightOutboxEntry> = {}): WeightOutboxEntry => ({
  kind: 'weight.log',
  client_id: 'w1',
  user_id: 7,
  server_url: '',
  payload: { weight: 175, notes: '', logged_at: '2026-12-09T12:00:00.000Z', logged_on: '2026-12-09', client_id: 'w1' },
  queued_at: '2026-12-09T12:01:00.000Z',
  attempts: 1,
  state: 'pending',
  ...over,
})

beforeEach(() => {
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  useServerStore.setState({ serverUrl: '' })
  useLogOutbox.setState({ entries: [] })
  // Loaded, so weights read in the account's own unit.
  useSettingsStore.setState({ loaded: true, loadFailed: false })
})

describe('PendingLogRow', () => {
  it('pending offers Upload now and Delete from this phone', async () => {
    await render(<PendingLogRow entry={food()} onEdit={jest.fn()} />)
    expect(screen.getByTestId('food-status-pending', { includeHiddenElements: true })).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Oats, Not uploaded' }))
    expect(await screen.findByText('Upload now')).toBeTruthy()
    expect(screen.getByText('Delete from this phone')).toBeTruthy()
    expect(screen.queryByText('Edit and retry')).toBeNull()
  })

  it('rejected says why and offers Edit and retry, which hands the entry to the form', async () => {
    const onEdit = jest.fn()
    const entry = food({ state: 'rejected', last_error: 'name is required' })
    await render(<PendingLogRow entry={entry} onEdit={onEdit} />)
    expect(screen.getByTestId('food-status-rejected', { includeHiddenElements: true })).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Oats, Not accepted' }))
    expect(await screen.findByText('The server said: Name is required')).toBeTruthy()
    expect(screen.queryByText('Upload now')).toBeNull()
    await fireEvent.press(screen.getByText('Edit and retry'))
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith(entry))
  })

  it('a weigh-in keeps its decimal in the reader\'s notation: en 180.4, es 180,4 (#325)', async () => {
    const entry = weight({ payload: { ...weight().payload, weight: 180.4 } })
    await i18n.changeLanguage('en')
    const view = await render(<PendingLogRow entry={entry} onEdit={jest.fn()} />)
    expect(screen.getByText('180.4 lb')).toBeTruthy()
    await view.unmount()
    try {
      await i18n.changeLanguage('es')
      await render(<PendingLogRow entry={entry} onEdit={jest.fn()} />)
      expect(screen.getByText(/180,4/)).toBeTruthy()
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('a weigh-in draws as a weight row with the same menu', async () => {
    await render(<PendingLogRow entry={weight()} onEdit={jest.fn()} />)
    expect(screen.getByText('175.0 lb')).toBeTruthy()
    expect(screen.getByTestId('weight-status-pending', { includeHiddenElements: true })).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: /175\.0 lb, .*, Not uploaded/ }))
    expect(await screen.findByText('Upload now')).toBeTruthy()
  })

  it('an entry bound for another server says why and offers no upload', async () => {
    await render(<PendingLogRow entry={food({ server_url: 'https://other.example' })} onEdit={jest.fn()} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Oats, Other server' }))
    expect(await screen.findByText('Waiting for other.example. Switch back to that server to upload it.')).toBeTruthy()
    expect(screen.queryByText('Upload now')).toBeNull()
  })

  it('Delete from this phone confirms, then removes the entry', async () => {
    useLogOutbox.setState({ entries: [food()] })
    await render(<PendingLogRow entry={food()} onEdit={jest.fn()} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Oats, Not uploaded' }))
    await fireEvent.press(await screen.findByText('Delete from this phone'))
    expect(await screen.findByText('Delete this food entry?')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(useLogOutbox.getState().entries).toHaveLength(0))
  })
})

describe('upload counts across both queues', () => {
  it('counts food and weigh-ins together, this server only', () => {
    const entries = [food(), weight({ state: 'rejected' }), food({ client_id: 'f2', server_url: 'https://other.example' })]
    expect(countUploads(entries, '')).toEqual({ waiting: 1, needsFix: 1 })
  })

  it('useUploadCounts ignores another account\'s log entries', async () => {
    useLogOutbox.setState({ entries: [food(), food({ client_id: 'f2', user_id: 8 })] })
    const { result } = await renderHook(() => useUploadCounts())
    expect(result.current).toEqual({ waiting: 1, needsFix: 0 })
  })
})
