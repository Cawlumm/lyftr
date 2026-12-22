import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, useSettingsStore, useWorkoutSession } from './lyftr'
import Home from '../../app/(tabs)/index'
import Workouts from '../../app/(tabs)/workouts/index'
import WorkoutDetail from '../../app/(tabs)/workouts/[id]'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import ProgramDetail from '../../app/(tabs)/programs/[id]'
import { ExerciseWorkoutsScreen } from '../components/workouts/history/ExerciseWorkoutsScreen'
import Weight from '../../app/(tabs)/weight/index'
import WeightDetail from '../../app/(tabs)/weight/[id]'
import Settings from '../../app/(tabs)/settings/index'

// While the unit is unknown nothing claims one: no unit in a header or chip, and a dash for a saved
// weight rather than a number in a guessed unit.

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: '7', exerciseId: '1' }),
  useIsFocused: () => false,
  useFocusEffect: (effect: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('react').useEffect(effect, [effect])
  },
  useNavigation: () => ({ getParent: () => undefined }),
  usePathname: () => '/',
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const bench = { id: 1, name: 'Bench Press', muscle_group: 'chest', tracking_type: 'weight_reps' }
const workout = {
  id: 7, name: 'Push day', notes: '', duration: 3600, started_at: new Date().toISOString(), tz_offset_minutes: 0,
  exercises: [{ id: 1, exercise_id: 1, exercise: bench, sets: [{ set_number: 1, reps: 5, weight: 2710 }] }],
}
const program = {
  id: 7, name: 'PPL', notes: '', created_at: '2026-04-25T10:00:00Z', updated_at: '2026-04-25T10:00:00Z', current_day_index: 0,
  days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [{ exercise_id: 1, exercise: bench, rest_seconds: 60, sets: [{ set_number: 1, target_reps: 5, target_weight: 2710 }] }] }],
}
// 2710 lb as lb, as kg, and the volume of five of them either way.
const FIGURES = /2,?710|1,?229|13,?550|6,?146/

const log = { id: 7, weight: 200, logged_at: '2026-04-25T10:00:00Z', logged_on: '2026-04-25' }
// Any way of writing a weight's unit: "200 lb", "Weight (kg)", a chip of its own.
const UNIT = /(^|[\s(])(lb|lbs|kg)($|[\s).,])/

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.getState().reset()
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  jest.spyOn(client.userAPI, 'getSettings').mockImplementation(() => new Promise(() => {}))
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([log] as never)
  jest.spyOn(client.weightAPI, 'stats').mockResolvedValue({ total_entries: 1, latest: 200, starting: 200, avg: 200, min: 200, max: 200 } as never)
  jest.spyOn(client.weightAPI, 'get').mockResolvedValue(log as never)
})
afterEach(() => jest.restoreAllMocks())

const arrive = () => act(async () => {
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, settings: { ...s.settings, weight_unit: 'kg' } }))
})

it('the weight page shows no unit and no figure in one until it is known', async () => {
  await render(<Weight />)
  await act(async () => {})
  expect(screen.queryAllByText(UNIT)).toEqual([])
  expect(screen.queryAllByText(/200|90\.7/)).toEqual([])
  // Spoken names too: none says a figure in a unit.
  expect(screen.queryAllByLabelText(/\d\s?(lb|lbs|kg)\b|\((lb|lbs|kg)\)/, { includeHiddenElements: true })).toEqual([])
  await arrive()
  expect(screen.getAllByText(/90\.7/).length).toBeGreaterThan(0)
  expect(screen.getByLabelText(/^weight, 90\.7 kg/)).toBeTruthy()
})

const claimsNothing = () => {
  // A list's bar is one named target with its words hidden under it: they are read here too.
  expect(screen.queryAllByText(UNIT, { includeHiddenElements: true })).toEqual([])
  expect(screen.queryAllByText(FIGURES, { includeHiddenElements: true })).toEqual([])
  expect(screen.queryAllByLabelText(/\d\s?(lb|lbs|kg)\b|\((lb|lbs|kg)\)/, { includeHiddenElements: true })).toEqual([])
}

it.each([
  ['Home', () => <Home />, 'Push'],
  ['the workout list', () => <Workouts />, 'Push day'],
  ['a workout', () => <WorkoutDetail />, 'Bench Press'],
  ['a program', () => <ProgramDetail />, 'PPL'],
  ['an exercise\'s history', () => <ExerciseWorkoutsScreen backFallback="/workouts" />, 'Bench Press'],
])('%s shows no unit and no weight until the unit is known', async (_name, screenOf, landmark) => {
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([workout] as never)
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue(workout as never)
  // History reads summaries; a server without them answers so, and the workouts are read whole.
  jest.spyOn(client.workoutAPI, 'summaries').mockRejectedValue({ response: { status: 404 } })
  jest.spyOn(client.programAPI, 'list').mockResolvedValue([program] as never)
  jest.spyOn(client.programAPI, 'get').mockResolvedValue(program as never)
  jest.spyOn(client.foodAPI, 'stats').mockResolvedValue({ total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0 } as never)
  jest.spyOn(client.foodAPI, 'history').mockResolvedValue([] as never)
  jest.spyOn(client.exerciseAPI, 'get').mockResolvedValue(bench as never)
  jest.spyOn(client.exerciseAPI, 'getSummary').mockResolvedValue({ bodyweight: false, session_count: 1, range_counts: {} } as never)
  jest.spyOn(client.exerciseAPI, 'getWorkouts').mockResolvedValue([{ workout_id: 7, name: 'Push day', started_at: workout.started_at, tz_offset_minutes: 0, sets: [{ weight: 2710, reps: 5 }] }] as never)
  await render(screenOf())
  await waitFor(() => expect(screen.getAllByText(landmark, { exact: false, includeHiddenElements: true }).length).toBeGreaterThan(0))
  await act(async () => {})
  claimsNothing()
})

it('the finish sheet counts the sets and claims no volume', async () => {
  useWorkoutSession.getState().startSession('W', [{ exercise_id: 1, exercise: bench, notes: '', rest_seconds: 0, sets: [{ set_number: 1, target_reps: 5, target_weight: 0, actual_reps: 5, actual_weight: 2710, completed: true }] }] as never, 1, 1)
  await render(<ActiveWorkout />)
  await act(async () => { fireEvent.press(screen.getAllByText('Finish')[0]) })
  expect(screen.getAllByText('1 set', { exact: false }).length).toBeGreaterThan(0)
  claimsNothing()
  useWorkoutSession.getState().cancelSession()
})

it('a saved weigh-in reads as a dash, not as pounds', async () => {
  jest.spyOn(useSettingsStore.getState(), 'fetch').mockResolvedValue(undefined)
  await render(<WeightDetail />)
  await screen.findByText('–')
  expect(screen.queryByText('200')).toBeNull()
  expect(screen.queryAllByText(UNIT)).toEqual([])
  await fireEvent.press(screen.getByText('Edit'))
  expect(screen.getByLabelText('Weight', { includeHiddenElements: true }).props.value).toBe('')
  await arrive()
  expect(screen.getByLabelText('Weight').props.value).toBe('90.7')
})

it('Settings offers the assumed unit for correction while no read has given one', async () => {
  useSettingsStore.getState().assumeUnit('kg')
  await render(<Settings />)
  await fireEvent.press(screen.getByRole('button', { name: 'lbs' }))
  expect(useSettingsStore.getState()).toMatchObject({ assumedUnit: 'lbs' })
})

it('Settings sends only the target that was changed', async () => {
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, fetch: async () => {}, settings: { ...s.settings, calorie_target: 2400 } }) as never)
  const update = jest.fn(async () => {})
  useSettingsStore.setState({ update })
  await render(<Settings />)
  await fireEvent.press(screen.getByText('Save targets'))
  expect(update).not.toHaveBeenCalled()
  await fireEvent.changeText(screen.getByDisplayValue('150'), '180')
  await act(async () => { useSettingsStore.setState((s) => ({ settings: { ...s.settings, calorie_target: 2600 } })) })
  await fireEvent.press(screen.getByText('Save targets'))
  expect(update).toHaveBeenLastCalledWith({ protein_target: 180 })
  expect(screen.getByDisplayValue('2600')).toBeTruthy()
  // And a save that fails leaves what was typed in the field.
  update.mockImplementationOnce(async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, protein_target: 180 } }))
    await Promise.resolve()
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, protein_target: 150 } }))
    throw new Error('down')
  })
  await act(async () => { fireEvent.press(screen.getByText('Save targets')) })
  expect(screen.getByDisplayValue('180')).toBeTruthy()
})
