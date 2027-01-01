import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { daysAgoStr, howToLines, i18n, type OutboxEntry, type Program, type Workout } from '@lyftr/shared'
import Home from '../../app/(tabs)/index'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import { startProgramDay } from '../lib/startProgramDay'
import { client, useAuthStore, useServerStore, useSettingsStore, useTrainingHistory, useWorkoutOutbox, useWorkoutSession } from '../lib/lyftr'
import { WEEK_WORKOUTS } from '../components/dashboard/week'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
  usePathname: () => '/',
  useNavigation: () => ({ getParent: () => undefined }), useIsFocused: () => true,
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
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
  settings: { ...s, onboarded_at: 'x', days_per_week: 3, experience: 'new', calorie_target: 2000, protein_target: 150, carb_target: 250, fat_target: 65, targets_chosen: false, workout_layout: 'list', ...over } as never,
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
    expect(await screen.findByRole('heading', { name: 'Day 1 is ready when you are' })).toBeTruthy()
    expect(screen.getAllByText('Start day 1')).toHaveLength(1)
    // On no day yet: nobody said it was today.
    expect(screen.queryByLabelText(/sets planned/)).toBeNull()
    expect(screen.getByText('Food')).toBeTruthy()
    expect(screen.getByText('Body weight')).toBeTruthy()
    expect(screen.queryByText('kcal eaten')).toBeNull()
    expect(useTrainingHistory.getState().finished).toBe(0)
  })

  it('keeps the food line for someone who logs food, before breakfast too, with no target of theirs to miss', async () => {
    settings({ calorie_target: 2000 })
    serve({ workouts: [1, 2, 3].map(done), ate: [{ date: daysAgoStr(1) }] })
    await render(<Home />)
    expect(await screen.findByText('kcal eaten')).toBeTruthy()
    expect(screen.getByText('Today')).toBeTruthy()
    expect(screen.getByText('Body weight')).toBeTruthy()
  })

  it('shows what is left to someone who set a target', async () => {
    settings({ calorie_target: 2600, targets_chosen: true })
    serve()
    await render(<Home />)
    expect(await screen.findByText('2,600 left')).toBeTruthy()
  })
})

describe('Home and a workout on its way to the server', () => {
  const two = { ...plan, days: [plan.days[0], { ...plan.days[0], id: 2, order_index: 1, name: 'Full body B' }] } as Program
  const startedAt = new Date().toISOString()
  const entry = {
    kind: 'workout.create', client_id: 'cid', user_id: 7, server_url: useServerStore.getState().serverUrl, state: 'pending', attempts: 0, queued_at: startedAt,
    payload: { name: 'A', started_at: startedAt, program_id: 5, program_day_id: 1, exercises: [] }, session: { name: 'A', started_at: startedAt, exercises: [] },
  } as unknown as OutboxEntry
  const listed = { id: 1, name: 'A', duration: 60, started_at: startedAt.replace('Z', '+00:00'), exercises: [] } as unknown as Workout
  const lists = { workouts: jest.fn(), programs: jest.fn() }
  const queue = (entries: OutboxEntry[]) => act(async () => useWorkoutOutbox.setState({ entries }))

  beforeEach(async () => {
    useAuthStore.setState({ user: { id: 7, email: 'a@b.c', created_at: '' } })
    lists.workouts.mockReset().mockResolvedValue([])
    lists.programs.mockReset().mockResolvedValue([two])
    jest.spyOn(client.workoutAPI, 'list').mockImplementation(lists.workouts)
    jest.spyOn(client.programAPI, 'list').mockImplementation(lists.programs)
    jest.spyOn(client.foodAPI, 'stats').mockResolvedValue(NO_FOOD as never)
    jest.spyOn(client.foodAPI, 'history').mockResolvedValue([])
    jest.spyOn(client.weightAPI, 'list').mockResolvedValue([])
    jest.spyOn(client.weightAPI, 'stats').mockResolvedValue(null as never)
  })
  afterEach(() => queue([]))
  // Trained once, today: the week has one peg and the plan has moved on to the second day.
  const counted = () => screen.getByLabelText(/^Today, trained/)
  const oneDone = () => {
    expect(counted()).toBeTruthy()
    expect(screen.getAllByLabelText(/, trained/)).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Done for today' })).toBeTruthy()
    expect(screen.getByText(/^Full body B is next/)).toBeTruthy()
  }

  it('a first load that fails after a finish says so and offers a retry that works', async () => {
    lists.workouts.mockRejectedValueOnce(new Error('offline'))
    useTrainingHistory.setState({ finished: 0 })
    useTrainingHistory.getState().noteFinished()
    await render(<Home />)
    expect(await screen.findByText("Couldn't load your dashboard")).toBeTruthy()
    lists.workouts.mockResolvedValue([listed])
    await fireEvent.press(screen.getByText('Try again'))
    expect(await screen.findByLabelText(/^Today, trained/)).toBeTruthy()
  })

  it('an upload keeps the workout counted while Home reads the list it is now in', async () => {
    await queue([entry])
    await render(<Home />)
    await screen.findByLabelText(/^Today, trained/)
    oneDone()
    let answer: (w: Workout[]) => void = () => {}
    lists.workouts.mockReturnValue(new Promise((r) => { answer = r }))
    lists.programs.mockResolvedValue([{ ...two, current_day_index: 1 }])
    await queue([])
    // Home's own two reads. The goal plans read the longer list beside it, to see what was done.
    expect(lists.workouts.mock.calls.filter(([asked]) => asked?.limit === WEEK_WORKOUTS)).toHaveLength(2)
    oneDone()
    await act(async () => answer([listed]))
    await waitFor(oneDone)
  })

  it('a read that fails after the upload does not take the workout back', async () => {
    await queue([entry])
    await render(<Home />)
    await screen.findByLabelText(/^Today, trained/)
    lists.workouts.mockRejectedValue(new Error('offline'))
    await queue([])
    oneDone()
  })

  it('a workout the server has while its answer was lost counts once', async () => {
    lists.workouts.mockResolvedValue([listed])
    lists.programs.mockResolvedValue([{ ...two, current_day_index: 1 }])
    await queue([entry])
    await render(<Home />)
    await screen.findByLabelText(/^Today, trained/)
    oneDone()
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
  // Our own lines for the open lift, not the catalogue's step.
  const legPress = () => howToLines(i18n.t, { name: 'Leg Press' })[0]

  it('a new lifter\'s first: one exercise open with its how-to and the weight tip, the rest one line each', async () => {
    start(0, 'new')
    await render(<ActiveWorkout />)
    expect(screen.getByText('Exercise 1 of 3')).toBeTruthy()
    expect(screen.getAllByText(legPress())).toHaveLength(1)
    expect(screen.getAllByTestId('weight-tip')).toHaveLength(1)
    expect(pills()).toHaveLength(0)
    await fireEvent.press(screen.getByLabelText('Next, Bench Press'))
    expect(screen.getByText('Exercise 2 of 3')).toBeTruthy()
    expect(screen.getByLabelText('Next, Row')).toBeTruthy()
  })

  it('an experienced lifter\'s first: the full list, how-to a tap away, no tip and no superset buttons', async () => {
    start(0, 'experienced')
    await render(<ActiveWorkout />)
    expect(screen.queryByTestId('exercise-queue-row')).toBeNull()
    expect(screen.getAllByLabelText(/^How to, /)).toHaveLength(3)
    expect(screen.queryByText(legPress())).toBeNull()
    expect(screen.queryByText('Do it.')).toBeNull()
    expect(screen.queryByTestId('weight-tip')).toBeNull()
    expect(pills()).toHaveLength(0)
  })

  it('reopened with the server out of reach, an experienced lifter keeps the full list', async () => {
    start(0, 'experienced')
    // A failed settings read stands on defaults, which hold no experience.
    settings({ experience: undefined })
    await render(<ActiveWorkout />)
    expect(screen.queryByTestId('exercise-queue-row')).toBeNull()
    expect(screen.queryByTestId('weight-tip')).toBeNull()
  })

  it('a note is kept when another exercise is opened with the keyboard still up', async () => {
    start(0, 'new')
    await render(<ActiveWorkout />)
    await fireEvent.press(screen.getByLabelText('More, Leg Press'))
    await fireEvent.press(screen.getByText('Note'))
    await fireEvent.changeText(await screen.findByPlaceholderText('Add a note', {}, { timeout: 5000 }), 'seat 4')
    // The note's own button, under it.
    await fireEvent.press(screen.getByText('Save'))
    await fireEvent.press(screen.getByLabelText('Next, Bench Press'))
    expect(useWorkoutSession.getState().session!.exercises[0].notes).toBe('seat 4')
    await fireEvent.press(screen.getByLabelText('1 set, Leg Press'))
    expect(screen.getByLabelText('Notes, Leg Press: seat 4')).toBeTruthy()
  })

  it('a day the list sent without its how-to asks for it, and an unreachable server changes nothing', async () => {
    const bare = { ...plan, days: [{ ...plan.days[0], exercises: plan.days[0].exercises.map((e) => ({ ...e, exercise: { ...e.exercise, instructions: [] } })) }] } as Program
    const get = jest.spyOn(client.programAPI, 'get').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(plan)
    const steps = () => useWorkoutSession.getState().session!.exercises.map((e) => e.exercise.instructions)
    await act(async () => startProgramDay(bare, bare.days[0]))
    expect(steps()).toEqual([[], [], []])
    // Each start is of a new workout: a running one is not written over.
    await act(async () => useWorkoutSession.getState().cancelSession())
    await act(async () => startProgramDay(bare, bare.days[0]))
    expect(steps()).toEqual([['Do it.'], ['Do it.'], ['Do it.']])
    await act(async () => useWorkoutSession.getState().cancelSession())
    await act(async () => startProgramDay(plan, plan.days[0]))
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('after the first few, pairing is in each exercise\'s menu and not between them', async () => {
    start(3, 'experienced')
    await render(<ActiveWorkout />)
    expect(pills()).toHaveLength(0)
    await fireEvent.press(screen.getByLabelText('More, Leg Press'))
    expect(screen.getByText('Superset with…')).toBeTruthy()
  })

  it('the count is taken at the start: an answer that comes later moves nothing', async () => {
    start(0, 'new')
    await render(<ActiveWorkout />)
    await act(async () => useTrainingHistory.setState({ finished: 9 }))
    expect(screen.getByText('Exercise 1 of 3')).toBeTruthy()
    expect(screen.getByText(legPress())).toBeTruthy()
  })
})
