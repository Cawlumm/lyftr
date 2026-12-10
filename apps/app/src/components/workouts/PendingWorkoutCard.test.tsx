import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { OutboxEntry } from '@lyftr/shared'
import { PendingWorkouts } from './PendingWorkoutCard'
import { useAuthStore, useServerStore, useWorkoutOutbox } from '../../lib/lyftr'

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

describe('PendingWorkouts', () => {
  it('shows a queued workout as "Not uploaded yet" with its set count', async () => {
    useWorkoutOutbox.setState({ entries: [entry()] })
    await render(<PendingWorkouts />)
    expect(screen.getByText('Leg day')).toBeTruthy()
    expect(screen.getByText('Not uploaded yet')).toBeTruthy()
    expect(screen.getByText(/3 sets/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload now' })).toBeTruthy()
  })

  it('shows nothing for another account\'s workout, and a rejected one with its reason', async () => {
    useWorkoutOutbox.setState({
      entries: [
        entry({ client_id: 'other', user_id: 8 }),
        entry({ client_id: 'bad', state: 'rejected', last_error: 'name is required' }),
      ],
    })
    await render(<PendingWorkouts />)
    expect(screen.getAllByText('Leg day')).toHaveLength(1)
    expect(screen.getByText('name is required')).toBeTruthy()
    expect(screen.getByText('Not accepted')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open to fix' })).toBeTruthy()
  })

  it('greys an entry bound for another server and offers no upload', async () => {
    useWorkoutOutbox.setState({ entries: [entry({ server_url: 'https://other.example' })] })
    await render(<PendingWorkouts />)
    expect(screen.getByText('Will upload to other.example')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Upload now' })).toBeNull()
  })
})
