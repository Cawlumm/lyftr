import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { daysAgoStr, i18n, type Program, type Workout } from '@lyftr/shared'
import Home from '../../app/(tabs)/index'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import { client, useSettingsStore, useTrainingHistory, useWorkoutSession } from '../lib/lyftr'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
  usePathname: () => '/',
  useNavigation: () => ({ getParent: () => undefined }),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('../components/yearReview/YearReviewBanner', () => ({ useYearReviewBanner: () => ({ pending: false, show: false }), YearReviewBanner: () => null }))

const NO_FOOD = { date: '', total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0, total_fiber: 0, workout_count: 0 }
const names = ['Leg Press', 'Bench Press', 'Row']
const exercises = names.map((name, i) => ({
  exercise_id: i + 1, exercise: { id: i + 1, name, muscle_group: 'chest', equipment: 'machine', instructions: ['Do it.'] }, notes: '',
  sets: [{ id: i + 1, set_number: 1, target_reps: 10, target_weight: 0 }],
}))
const plan = { id: 5, name: 'Starter plan', created_at: '', current_day_index: 0, days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Full body A', exercises }] } as unknown as Program
const done = (n: number) => ({ id: n, name: `W${n}`, duration: 60, started_at: `${daysAgoStr(n)}T12:00:00Z`, tz_offset_minutes: 0, exercises: [] }) as unknown as Workout

const settings = (over: object) => useSettingsStore.setState(({ settings: s }) => ({
  loaded: true, loadFailed: false,
  settings: { ...s, onboarded_at: 'x', days_per_week: 3, experience: 'new', calorie_target: 2000, protein_target: 150, carb_target: 250, fat_target: 65, workout_layout: 'list', ...over } as never,
}))

beforeEach(async () => {
  jest.restoreAllMocks()
  await i18n.changeLanguage('en')
  settings({})
  useTrainingHistory.getState().reset()
  useWorkoutSession.setState({ session: null })
})
afterEach(async () => { await act(async () => { useWorkoutSession.setState({ session: null }) }) })

describe('Home', () => {
  const serve = ({ workouts = [] as Workout[], food = NO_FOOD, ate = [] as object[] } = {}) => {
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue(workouts)
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([plan])
    jest.spyOn(client.foodAPI, 'stats').mockResolvedValue(food as never)
    jest.spyOn(client.foodAPI, 'history').mockResolvedValue(ate as never)
    jest.spyOn(client.weightAPI, 'list').mockResolvedValue([])
    jest.spyOn(client.weightAPI, 'stats').mockResolvedValue(null as never)
  }

  it('opens for an account with nothing in it: the workout, the week, and no numbers nobody set', async () => {
    serve()
    await render(<Home />)
    expect(await screen.findByText('Full body A')).toBeTruthy()
    expect(screen.getAllByText('Start now')).toHaveLength(1)
    expect(screen.getByText('0 of 3 workouts')).toBeTruthy()
    expect(screen.getByText('Track food or body weight')).toBeTruthy()
    for (const gone of ["Today's nutrition", 'Volume trend', 'Consistency', 'Weight']) expect(screen.queryByText(gone)).toBeNull()
    expect(useTrainingHistory.getState().finished).toBe(0)
  })

  it('keeps everything for someone who trains and logs food, before breakfast too', async () => {
    serve({ workouts: [1, 2, 3].map(done), ate: [{ date: daysAgoStr(1) }] })
    await render(<Home />)
    for (const card of ["Today's nutrition", 'Volume trend', 'Consistency', 'Muscle balance', 'Last workout', 'Track body weight']) {
      expect(await screen.findByText(card)).toBeTruthy()
    }
  })

  it('shows nutrition to someone who set a target', async () => {
    settings({ calorie_target: 2600 })
    serve()
    await render(<Home />)
    expect(await screen.findByText("Today's nutrition")).toBeTruthy()
  })
})

describe('the running workout', () => {
  const start = (finished: number | null, experience: string) => {
    settings({ experience })
    jest.spyOn(client.workoutAPI, 'list').mockImplementation(() => new Promise(() => {}))
    useTrainingHistory.setState({ finished })
    useWorkoutSession.getState().startSession('Starter plan', exercises.map((e) => ({
      ...e, sets: e.sets.map((s) => ({ ...s, actual_reps: 10, actual_weight: 0, completed: false })),
    })) as never, 5, 1, { day_name: 'Full body A', next_day_name: null })
  }
  const pills = () => screen.queryAllByLabelText(/^Superset /)

  it('a new lifter\'s first: one exercise open with its how-to and the weight tip, the rest one line each', async () => {
    start(0, 'new')
    await render(<ActiveWorkout />)
    expect(screen.getByText('Full body A')).toBeTruthy()
    expect(screen.getByText('Exercise 1 of 3')).toBeTruthy()
    expect(screen.getAllByText('Do it.')).toHaveLength(1)
    expect(screen.getAllByTestId('weight-tip')).toHaveLength(1)
    expect(pills()).toHaveLength(0)
    await fireEvent.press(screen.getByLabelText('Next, Bench Press'))
    expect(screen.getByText('Exercise 2 of 3')).toBeTruthy()
    expect(screen.getByLabelText('Next, Row')).toBeTruthy()
  })

  it('an experienced lifter\'s first: the full list, folded how-tos, no tip and no superset buttons', async () => {
    start(0, 'experienced')
    await render(<ActiveWorkout />)
    expect(screen.queryByTestId('exercise-queue-row')).toBeNull()
    expect(screen.getAllByTestId('how-to')).toHaveLength(3)
    expect(screen.queryByText('Do it.')).toBeNull()
    expect(screen.queryByTestId('weight-tip')).toBeNull()
    expect(pills()).toHaveLength(0)
  })

  it('after the first few the superset buttons are back', async () => {
    start(3, 'experienced')
    await render(<ActiveWorkout />)
    expect(pills().length).toBeGreaterThan(0)
  })

  it('the count is taken at the start: an answer that comes later moves nothing', async () => {
    start(0, 'new')
    await render(<ActiveWorkout />)
    await act(async () => useTrainingHistory.setState({ finished: 9 }))
    expect(screen.getByText('Exercise 1 of 3')).toBeTruthy()
    expect(screen.getByText('Do it.')).toBeTruthy()
  })
})
