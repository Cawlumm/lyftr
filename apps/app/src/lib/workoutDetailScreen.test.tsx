import { render, screen } from '@testing-library/react-native'
import { Dimensions } from 'react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, useSettingsStore } from './lyftr'
import WorkoutDetail from '../../app/(tabs)/workouts/[id]'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: '9' }),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const workout = {
  id: 9, name: 'Mixed day', notes: '', duration: 3600, started_at: '2026-03-10T12:00:00Z', tz_offset_minutes: 0,
  exercises: [
    {
      id: 1, exercise_id: 1, exercise: { id: 1, name: 'Bench Press', muscle_group: 'chest' },
      sets: [{ set_number: 1, reps: 5, weight: 2710, duration: 0, distance: 0 }],
    },
    {
      id: 2, exercise_id: 2, exercise: { id: 2, name: 'Run', muscle_group: 'cardio', tracking_type: 'distance_time' },
      sets: [{ set_number: 1, reps: 0, weight: 0, duration: 1800, distance: 4110 }],
    },
  ],
}

const setWidth = (width: number) => jest.spyOn(Dimensions, 'get').mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 })

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: async () => {}, settings: { ...useSettingsStore.getState().settings, weight_unit: 'lbs' } } as never)
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout as never)
})
afterEach(() => jest.restoreAllMocks())

it('names the back control generically, as a button', async () => {
  await render(<WorkoutDetail />)
  const back = await screen.findByRole('button', { name: 'Back' })
  expect(back).toBeTruthy()
  expect(screen.queryByText('Workouts')).toBeNull()
})

it('shows all four stats with whole numbers, in Spanish too', async () => {
  await i18n.changeLanguage('es')
  await render(<WorkoutDetail />)
  await screen.findByText('Mixed day')
  expect(screen.getByText(/Distancia/)).toBeTruthy()
  expect(screen.getAllByText(/13\.550/).length).toBeGreaterThan(0)
  expect(screen.getAllByText(/2,55 mi/).length).toBeGreaterThan(0)
})

it('lays four stats out two by two on a phone width and four across on a wide one', async () => {
  setWidth(320)
  const narrow = await render(<WorkoutDetail />)
  await screen.findByText('Mixed day')
  expect(screen.getByTestId('workout-stats-row-1')).toBeTruthy()
  narrow.unmount()
  setWidth(1024)
  await render(<WorkoutDetail />)
  await screen.findByText('Mixed day')
  expect(screen.getByTestId('workout-stats-row-0')).toBeTruthy()
  expect(screen.queryByTestId('workout-stats-row-1')).toBeNull()
})
