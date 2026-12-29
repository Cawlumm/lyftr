import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { daysAgoStr, type ExerciseWorkoutEntry } from '@lyftr/shared'

const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ exerciseId: '7' }),
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { client } from '../../../lib/lyftr'
import { ExerciseWorkoutsScreen } from './ExerciseWorkoutsScreen'

const row = (id: number): ExerciseWorkoutEntry => ({
  workout_id: id, name: `Workout ${id}`, started_at: `${daysAgoStr(id)}T12:00:00Z`, tz_offset_minutes: 0, is_record: id === 1,
  sets: [{ weight: 100, reps: 5 }],
})

afterEach(() => { jest.restoreAllMocks(); mockPush.mockReset() })

describe('ExerciseWorkoutsScreen', () => {
  const mocks = (pages: ExerciseWorkoutEntry[][]) => {
    jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue({ id: 7, name: 'Landmine Press' } as never)
    jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue({ bodyweight: false } as never)
    return jest.spyOn(client.exerciseAPI, 'getWorkouts').mockImplementation(async (_id, offset) => pages[offset / 20] ?? [])
  }

  it('names the exercise and lists its workouts', async () => {
    mocks([[row(1), row(2)]])
    await render(<ExerciseWorkoutsScreen backFallback="/workouts" />)
    expect(await screen.findByText('Landmine Press')).toBeTruthy()
    expect(await screen.findByText('Workout 1')).toBeTruthy()
    expect(screen.getByLabelText(/^Workout 1, .*\. Best$/)).toBeTruthy()
    expect(screen.queryByText('Load more')).toBeNull()
    await fireEvent.press(screen.getByText('Workout 2'))
    expect(mockPush).toHaveBeenCalledWith('/workouts/2')
  })

  it('waits for the summary and shows an error with retry when it fails', async () => {
    const getSummary = jest.spyOn(client.exerciseAPI, 'getSummary').mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ bodyweight: true } as never)
    jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue({ id: 7, name: 'Landmine Press' } as never)
    jest.spyOn(client.exerciseAPI, 'getWorkouts').mockResolvedValue([{ ...row(1), sets: [{ weight: 0, reps: 12 }] }])
    await render(<ExerciseWorkoutsScreen backFallback="/workouts" />)
    expect(await screen.findByText("Couldn't load your history")).toBeTruthy()
    expect(screen.queryByText('0 × 12')).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Workout 1')).toBeTruthy()
    expect(screen.queryByText('0 × 12')).toBeNull()
    expect(getSummary).toHaveBeenCalledTimes(2)
  })

  it('loads the next page on Load more', async () => {
    const full = Array.from({ length: 20 }, (_, i) => row(i + 1))
    const get = mocks([full, [row(21)]])
    await render(<ExerciseWorkoutsScreen backFallback="/workouts" />)
    await fireEvent.press(await screen.findByText('Load more'))
    expect(await screen.findByText('Workout 21')).toBeTruthy()
    expect(get).toHaveBeenLastCalledWith(7, 20, 20)
    await waitFor(() => expect(screen.queryByText('Load more')).toBeNull())
  })
})

it('calls the page Every time, with the short name under it', async () => {
  jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue({ id: 7, name: 'Barbell Bench Press - Medium Grip' } as never)
  jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue({ bodyweight: false } as never)
  jest.spyOn(client.exerciseAPI, 'getWorkouts').mockResolvedValue([])
  await render(<ExerciseWorkoutsScreen backFallback="/workouts" />)
  expect(await screen.findByRole('heading', { name: 'Every time' })).toBeTruthy()
  expect(await screen.findByText('Barbell Bench Press')).toBeTruthy()
})
