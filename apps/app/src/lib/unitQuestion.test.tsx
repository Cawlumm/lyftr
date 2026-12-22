import { Dimensions, Platform } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type ActiveSession } from '@lyftr/shared'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from './lyftr'
import { saveWeightLog } from './saveLog'
import { useUnitAsk } from './useUnitKnown'
import AddWorkout from '../../app/(tabs)/workouts/new'
import EditWorkout from '../../app/(tabs)/workouts/[id]/edit'
import AddProgram from '../../app/(tabs)/programs/new'
import Weight from '../../app/(tabs)/weight/index'
import WeightDetail from '../../app/(tabs)/weight/[id]'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import { GymModeWorkout } from '../components/workouts/GymModeWorkout'
import EditProgram from '../../app/(tabs)/programs/[id]/edit'
import { ASK_AFTER_MS } from '../components/settings/UnitQuestion'
import { QuickWeighInSheet } from '../components/dashboard/QuickWeighInSheet'

// Where a weight can be typed, and no read or stored copy has said the unit: the person is asked,
// and what they type keeps its weight when the account's unit arrives (#379).

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  useLocalSearchParams: () => ({ id: '7' }),
  useIsFocused: () => true,
  useFocusEffect: jest.fn(),
  usePathname: () => '/workouts/active',
  useNavigation: () => ({ getParent: () => undefined }),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('./saveLog', () => ({ saveWeightLog: jest.fn(async () => ({ status: 'queued' })) }))

const QUESTION = 'Do you lift in kg or lb?'
const LB_PER_KG = 2.20462
const WEIGHT_FIELD = /weight.*bench press|bench press.*weight/i
const REPS_FIELD = /reps.*bench press|bench press.*reps/i

const session = (): ActiveSession => ({
  name: 'Workout', started_at: new Date().toISOString(), tz_offset_minutes: 0,
  exercises: [{
    exercise_id: 1,
    exercise: { id: 1, name: 'Bench Press', muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '' },
    notes: '', rest_seconds: 90,
    sets: [{ set_number: 1, target_reps: 8, target_weight: 0, actual_reps: 8, actual_weight: 0, completed: false }],
  }],
})
const stored = () => useWorkoutSession.getState().session!.exercises[0].sets[0].actual_weight
// The question raises itself a moment after the screen is up.
const asked = () => screen.findByText(QUESTION, {}, { timeout: ASK_AFTER_MS + 2000 })
const choose = async (unit: 'kg' | 'lb') => {
  if (!screen.queryByText(QUESTION)) await asked()
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: unit })) })
}
// The account's settings arrive.
const arrive = async (weight_unit: 'kg' | 'lbs') => {
  await act(async () => {
    useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, assumedUnit: null, settings: { ...s.settings, weight_unit } }))
  })
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.getState().reset()
  useUnitAsk.getState().ask(false)
  useWorkoutSession.getState().cancelSession()
  // A read that failed and nothing kept: the defaults are standing.
  // The list's own fields: a phone that chose it.
  await mockAsyncStorage.setItem('lyftr_workout_layout', 'list')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: true, settings: { ...settings, workout_layout: 'list' } }))
  jest.spyOn(client.userAPI, 'getSettings').mockImplementation(() => new Promise(() => {}))
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([] as never)
  jest.spyOn(client.weightAPI, 'stats').mockResolvedValue({ total_entries: 0 } as never)
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([] as never)
  jest.mocked(saveWeightLog).mockClear()
})
afterEach(() => jest.restoreAllMocks())

it.each([
  ['new workout', () => <AddWorkout />],
  ['new program', () => <AddProgram />],
  ['weigh-in page', () => <Weight />],
  ['quick weigh-in', () => <QuickWeighInSheet open lastValue={null} onClose={jest.fn()} onSuccess={jest.fn()} onQueued={jest.fn()} />],
  ['live workout, list', () => { useWorkoutSession.getState().startSession('W', session().exercises, 1, 1); return <ActiveWorkout /> }],
  ['live workout, gym mode', () => { useWorkoutSession.setState({ session: session(), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 }); return <GymModeWorkout /> }],
])('%s asks for the unit, and stops asking once it is known', async (_where, screenOf) => {
  await render(screenOf())
  await asked()
  expect(screen.getByText('Your settings have not loaded yet.')).toBeTruthy()
  await choose('kg')
  expect(screen.queryByText(QUESTION)).toBeNull()
  expect(useSettingsStore.getState()).toMatchObject({ assumedUnit: 'kg' })
})

it('a saved weigh-in asks when it is opened for editing', async () => {
  jest.spyOn(client.weightAPI, 'get').mockResolvedValue({ id: 7, weight: 200, logged_at: '2026-04-25T10:00:00Z', logged_on: '2026-04-25' } as never)
  jest.spyOn(useSettingsStore.getState(), 'fetch').mockResolvedValue(undefined)
  await render(<WeightDetail />)
  await act(async () => { fireEvent.press(await screen.findByText('Edit')) })
  await asked()
  expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState).toMatchObject({ disabled: true })
})

it('nothing is asked when the unit is the account\'s own', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: false })
  await render(<AddWorkout />)
  expect(screen.queryByText(QUESTION)).toBeNull()
})

// The weigh-in page draws a wide browser window with a layout of its own.
it('a wide window asks too, by itself and at a press on the locked field', async () => {
  const web = jest.replaceProperty(Platform, 'OS', 'web')
  const wide = jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1280, height: 720, scale: 1, fontScale: 1 })
  // The number to lock stands on the page once there is a weigh-in from another day.
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([{ id: 1, weight: 200, logged_on: '2020-01-01', logged_at: '2020-01-01T12:00:00Z' }] as never)
  try {
    await render(<Weight />)
    await asked()
    await act(async () => { useUnitAsk.getState().ask(false) })
    await fireEvent.press(screen.getByTestId('unit-lock'))
    expect(screen.getByText(QUESTION)).toBeTruthy()
  } finally {
    wide.mockRestore()
    web.restore()
  }
})

it('closing the question leaves the screen usable, and the weight field takes nothing but asks again', async () => {
  useWorkoutSession.getState().startSession('W', session().exercises, 1, 1)
  await render(<ActiveWorkout />)
  await asked()
  await act(async () => { useUnitAsk.getState().ask(false) })
  await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull())
  const field = screen.getByLabelText(WEIGHT_FIELD, { includeHiddenElements: true })
  expect(field.props.editable).toBe(false)
  expect(screen.getByLabelText(REPS_FIELD).props.editable).toBe(true)
  await act(async () => { fireEvent.press(screen.getByTestId('unit-lock')) })
  expect(screen.getByText(QUESTION)).toBeTruthy()
})

it('a set typed as kg stays that weight when the account turns out to be in lb', async () => {
  useWorkoutSession.getState().startSession('W', session().exercises, 1, 1)
  await render(<ActiveWorkout />)
  await choose('kg')
  const field = () => screen.getByLabelText(WEIGHT_FIELD)
  await fireEvent.changeText(field(), '100')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
  await arrive('lbs')
  expect(field().props.value).toBe('220.5')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('a weigh-in typed as kg is shown in lb when that arrives, and saves the same weight', async () => {
  await render(<Weight />)
  await choose('kg')
  await act(async () => { fireEvent.press(await screen.findByRole('button', { name: 'Enter my weight' })) })
  await fireEvent.changeText(screen.getByLabelText('weight, kg'), '100')
  await arrive('lbs')
  expect(screen.getByLabelText('weight, lb').props.value).toBe('220.5')
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Done' })) })
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Save' })) })
  expect(jest.mocked(saveWeightLog).mock.calls[0][0].weight).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('a quick weigh-in in progress is converted, not overwritten by the last one', async () => {
  // 200 lb, which Home hands over in the unit on screen: 90.7 in kg, 200 in lb.
  const lastLog = { id: 1, weight: 200, logged_on: '2020-01-01', logged_at: '2020-01-01T00:00:00Z' } as never
  const sheet = (lastValue: number) => <QuickWeighInSheet open lastValue={lastValue} lastLog={lastLog} onClose={jest.fn()} onSuccess={jest.fn()} onQueued={jest.fn()} />
  const view = await render(sheet(200))
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'kg' })) })
  await view.rerender(sheet(90.7))
  await fireEvent.press(screen.getByLabelText('weight, 90.7 kg. Type it'))
  await fireEvent.changeText(screen.getByLabelText('weight, kg'), '100')
  await arrive('lbs')
  await view.rerender(sheet(200))
  expect(screen.getByLabelText('weight, lb').props.value).toBe('220.5')
})

// The sheet was opened by the person, so it asks at once.
it('a press on a locked field asks at once', async () => {
  useWorkoutSession.getState().startSession('W', session().exercises, 1, 1)
  await render(<ActiveWorkout />)
  expect(screen.queryByText(QUESTION)).toBeNull()
  await act(async () => { fireEvent.press(screen.getByTestId('unit-lock')) })
  expect(screen.getByText(QUESTION)).toBeTruthy()
})

it('a read that lands just late never raises the question', async () => {
  jest.useFakeTimers()
  await render(<AddWorkout />)
  await act(async () => { await jest.advanceTimersByTimeAsync(ASK_AFTER_MS - 200) })
  await arrive('kg')
  await act(async () => { await jest.advanceTimersByTimeAsync(1000) })
  expect(screen.queryByText(QUESTION)).toBeNull()
  jest.useRealTimers()
})

it('gym mode: the main button asks for the unit before it opens the weight for typing', async () => {
  useWorkoutSession.setState({ session: session(), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  await render(<GymModeWorkout />)
  await act(async () => { fireEvent.press(screen.getByLabelText('Enter the weight')) })
  expect(screen.getByText(QUESTION)).toBeTruthy()
  // Asking is not the first of the two presses that log a set without a weight.
  await choose('kg')
  await act(async () => { fireEvent.press(screen.getByLabelText('Enter the weight')) })
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].completed).toBe(false)
})

it('gym mode plate takes nothing until the unit is known, then keep what was typed', async () => {
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'gym' } }))
  useWorkoutSession.setState({ session: session(), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  await render(<GymModeWorkout />)
  expect(screen.getByLabelText('Weight', { includeHiddenElements: true }).props.editable).toBe(false)
  await choose('kg')
  await fireEvent.changeText(screen.getByLabelText('Weight'), '100')
  await arrive('lbs')
  expect(screen.getByLabelText('Weight').props.value).toBe('220.5')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('a distance waits for the unit too, and keeps its length', async () => {
  const runs = session().exercises
  runs[0].exercise = { ...runs[0].exercise, tracking_type: 'distance_time' } as never
  useWorkoutSession.getState().startSession('W', runs, 1, 1)
  await render(<ActiveWorkout />)
  const field = () => screen.getByLabelText(/distance.*bench press|bench press.*distance/i, { includeHiddenElements: true })
  expect(field().props.editable).toBe(false)
  await choose('kg')
  await fireEvent.changeText(field(), '5')
  await arrive('lbs')
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].distance).toBeCloseTo(5000, 3)
  expect(field().props.value).toBe('3.11')
})

it('a set typed as kg reads the same after a restart that finds the account in lb', async () => {
  useAuthStore.setState({ user: { id: 1, email: 'a@b.c' }, isAuthenticated: true, isHydrated: true } as never)
  useServerStore.setState({ isHydrated: true, serverUrl: '' })
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  useWorkoutSession.getState().startSession('W', session().exercises, 1, 1)
  const view = await render(<ActiveWorkout />)
  await choose('kg')
  await fireEvent.changeText(screen.getByLabelText(WEIGHT_FIELD), '100')
  await act(async () => { await new Promise((r) => setTimeout(r, 1000)) })
  await view.unmount()
  // A new run of the app: the session comes back from the phone.
  useWorkoutSession.setState({ session: null, isHydrated: false })
  await act(async () => { await useWorkoutSession.getState().hydrate() })
  await arrive('lbs')
  await render(<ActiveWorkout />)
  expect(screen.getByLabelText(WEIGHT_FIELD).props.value).toBe('220.5')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('a program saved after the unit changed under it stores what was typed', async () => {
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, settings: { ...s.settings, weight_unit: 'kg' } }))
  jest.spyOn(client.programAPI, 'get').mockResolvedValue({
    id: 7, name: 'PPL', notes: '',
    days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Squat', tracking_type: 'weight_reps' }, notes: '', rest_seconds: 60, sets: [{ set_number: 1, target_reps: 5, target_weight: 100 }] }] }],
  } as never)
  const update = jest.spyOn(client.programAPI, 'update').mockResolvedValue({} as never)
  await render(<EditProgram />)
  const field = () => screen.getByLabelText(/^Set weight/i)
  await screen.findByText('Squat')
  await fireEvent.changeText(field(), '100')
  await arrive('lbs')
  expect(field().props.value).toBe('220.5')
  await fireEvent.press(screen.getByText('Save changes'))
  await waitFor(() => expect(update).toHaveBeenCalled())
  const sent = update.mock.calls[0][1] as unknown as { days: { exercises: { sets: { target_weight: number }[] }[] }[] }
  expect(sent.days[0].exercises[0].sets[0].target_weight).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('a form filled in one unit is converted when the other arrives, and saves the same weight', async () => {
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, settings: { ...s.settings, weight_unit: 'kg' } }))
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue({
    id: 7, name: 'Run', notes: '', duration: 3600, started_at: '2026-04-25T10:00:00Z', tz_offset_minutes: 0,
    exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Squat', tracking_type: 'weight_reps' }, notes: '', rest_seconds: 60, sets: [{ set_number: 1, reps: 5, weight: 50 }] }],
  } as never)
  const update = jest.spyOn(client.workoutAPI, 'update').mockResolvedValue({} as never)
  await render(<EditWorkout />)
  await screen.findByText('Squat')
  const field = () => screen.getByLabelText(/^Set weight/i)
  await fireEvent.changeText(field(), '100')
  await arrive('lbs')
  expect(field().props.value).toBe('220.5')
  await fireEvent.press(screen.getByText('Save changes'))
  await waitFor(() => expect(update).toHaveBeenCalled())
  const sent = update.mock.calls[0][1] as { exercises: { sets: { weight: number }[] }[] }
  expect(sent.exercises[0].sets[0].weight).toBeCloseTo(100 * LB_PER_KG, 6)
  expect(sent).not.toHaveProperty('unit')
})
