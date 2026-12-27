import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { OutboxEntry } from '@lyftr/shared'
import { PendingWorkouts } from './PendingWorkoutRow'
import { useAuthStore, useServerStore, useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { countUploads, usePendingUploads, useUploadCounts } from '../../lib/pendingUploads'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('../../lib/lyftr', () => ({
  ...jest.requireActual('../../lib/lyftr'),
  useServerInfo: () => ({ name: 'Lyftr', version: 'x', workout_client_id: true }),
}))

const entry = (over: Partial<OutboxEntry> = {}): OutboxEntry => ({
  kind: 'workout.create',
  client_id: 'c1',
  user_id: 7,
  server_url: '',
  payload: { name: 'Leg day', started_at: '2026-12-09T10:00:00.000Z', tz_offset_minutes: 0, exercises: [{ sets: [{}, {}] }, { sets: [{}] }] },
  session: { name: 'Leg day', started_at: '2026-12-09T10:00:00.000Z', exercises: [] } as any,
  queued_at: '2026-12-09T11:00:00.000Z',
  attempts: 1,
  state: 'pending',
  ...over,
})

beforeEach(() => {
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  useServerStore.setState({ serverUrl: '' })
  useWorkoutOutbox.setState({ entries: [] })
})

const openRow = async (name: RegExp) => { await fireEvent.press(screen.getByRole('button', { name })) }

describe('PendingWorkouts', () => {
  it('draws a queued workout as a bar with its status in words, named for assistive tech', async () => {
    useWorkoutOutbox.setState({ entries: [entry()] })
    await render(<PendingWorkouts />)
    expect(screen.getByText('Leg day', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByTestId('workout-status-pending', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText('Not uploaded', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Leg day, Wednesday, December 9, .*Not uploaded$/ })).toBeTruthy()
  })

  it('tapping it offers Upload now and Delete from this phone', async () => {
    useWorkoutOutbox.setState({ entries: [entry()] })
    await render(<PendingWorkouts />)
    await openRow(/^Leg day, .*Not uploaded$/)
    expect(await screen.findByText('Upload now')).toBeTruthy()
    expect(screen.getByText('Delete from this phone')).toBeTruthy()
  })

  it('its menu button opens the same actions', async () => {
    useWorkoutOutbox.setState({ entries: [entry()] })
    await render(<PendingWorkouts />)
    await fireEvent.press(screen.getByRole('button', { name: 'Leg day options' }))
    expect(await screen.findByText('Upload now')).toBeTruthy()
  })

  it('shows nothing for another account\'s workout; a rejected one says why and offers Open to fix', async () => {
    useWorkoutOutbox.setState({
      entries: [
        entry({ client_id: 'other', user_id: 8 }),
        entry({ client_id: 'bad', state: 'rejected', last_error: 'name is required' }),
      ],
    })
    await render(<PendingWorkouts />)
    expect(screen.getAllByText('Leg day', { includeHiddenElements: true })).toHaveLength(1)
    expect(screen.getByTestId('workout-status-rejected', { includeHiddenElements: true })).toBeTruthy()
    await openRow(/^Leg day, .*Not accepted$/)
    expect(await screen.findByText('The server said: Name is required')).toBeTruthy()
    expect(screen.getByText('Open to fix')).toBeTruthy()
  })

  it('an entry bound for another server says why and offers no upload', async () => {
    useWorkoutOutbox.setState({ entries: [entry({ server_url: 'https://other.example' })] })
    await render(<PendingWorkouts />)
    expect(screen.getByTestId('workout-status-elsewhere', { includeHiddenElements: true })).toBeTruthy()
    await openRow(/^Leg day, .*Other server$/)
    expect(await screen.findByText('Waiting for other.example. Switch back to that server to upload it.')).toBeTruthy()
    expect(screen.queryByText('Upload now')).toBeNull()
  })
})

describe('PendingWorkoutRow', () => {
  it('Open to fix leaves everything as it was when the entry cannot be removed', async () => {
    useWorkoutOutbox.setState({ entries: [entry({ state: 'rejected', last_error: 'name is required' })] })
    const restore = jest.spyOn(useWorkoutSession.getState(), 'restoreSession')
    jest.spyOn(useWorkoutOutbox.getState(), 'remove').mockRejectedValueOnce(Object.assign(new Error('disk full'), { response: { status: 400 } }))
    await render(<PendingWorkouts />)
    await openRow(/^Leg day, .*Not accepted$/)
    await fireEvent.press(await screen.findByText('Open to fix'))
    expect(await screen.findByText("Couldn't open this workout. Try again.")).toBeTruthy()
    expect(restore).not.toHaveBeenCalled()
    expect(useWorkoutOutbox.getState().entries).toHaveLength(1)
  })
})

describe('usePendingUploads', () => {
  it('lists the newest workout first', async () => {
    const at = (day: number) => ({ name: `Day ${day}`, started_at: `2026-12-0${day}T10:00:00.000Z`, exercises: [] })
    useWorkoutOutbox.setState({ entries: [entry({ client_id: 'a', payload: at(1) }), entry({ client_id: 'b', payload: at(3) }), entry({ client_id: 'c', payload: at(2) })] })
    const { result } = await renderHook(() => usePendingUploads())
    expect(result.current.map((e) => e.client_id)).toEqual(['b', 'c', 'a'])
  })
})

describe('countUploads', () => {
  it('counts only this server, and rejected entries apart from waiting ones', () => {
    const entries = [entry({ client_id: 'a' }), entry({ client_id: 'b', state: 'rejected' }), entry({ client_id: 'c', server_url: 'https://other.example' })]
    expect(countUploads(entries, '')).toEqual({ waiting: 1, needsFix: 1 })
    expect(countUploads(entries, 'https://other.example')).toEqual({ waiting: 1, needsFix: 0 })
  })
})

describe('useUploadCounts (what the backoff timer waits on)', () => {
  it('ignores another account\'s entries', async () => {
    useWorkoutOutbox.setState({ entries: [entry({ client_id: 'mine' }), entry({ client_id: 'theirs', user_id: 8 })] })
    const { result } = await renderHook(() => useUploadCounts())
    expect(result.current).toEqual({ waiting: 1, needsFix: 0 })
    useWorkoutOutbox.setState({ entries: [entry({ client_id: 'theirs', user_id: 8 })] })
    const again = await renderHook(() => useUploadCounts())
    expect(again.result.current.waiting).toBe(0)
  })
})
