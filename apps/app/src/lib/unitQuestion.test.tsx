import { Dimensions, Platform } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type ActiveSession } from '@lyftr/shared'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from './lyftr'
import { saveWeightLog } from './saveLog'
import { useUnitAsk } from './useUnitKnown'
import Weight from '../../app/(tabs)/weight/index'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import { GymModeWorkout } from '../components/workouts/GymModeWorkout'
import { ASK_AFTER_MS } from '../components/settings/UnitQuestion'
import { QuickWeighInSheet } from '../components/dashboard/QuickWeighInSheet'

// Where a weight can be typed, and no read or stored copy has said the unit: the person is asked,
// and what they type keeps its weight when the account's unit arrives (#379).

let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  router: { setParams: jest.fn(), push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
  useFocusEffect: jest.fn(),
  usePathname: () => '/workouts/active',
  useNavigation: () => ({ getParent: () => undefined }),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}))
import { reads, typeOnPad } from '../testing/pad'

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
    useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, assumedUnit: null, settings: { ...s.settings, weight_unit, distance_unit: weight_unit === 'kg' ? 'km' : 'mi' } }))
  })
}

beforeEach(async () => {
  mockParams = { id: '7' }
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
  mockParams = { entry: '7' }
  await render(<Weight />)
  await asked()
  await choose('kg')
  expect(screen.getByLabelText('weight, 90.7 kg. Type it')).toBeTruthy()
})

it('nothing is asked when the unit is the account\'s own', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: false })
  await render(<Weight />)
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
  // The reps are typed all the same.
  await typeOnPad(screen.getByLabelText(REPS_FIELD), '6')
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].actual_reps).toBe(6)
  await act(async () => { fireEvent.press(screen.getByTestId('unit-lock')) })
  expect(screen.getByText(QUESTION)).toBeTruthy()
})

it('a set typed as kg stays that weight when the account turns out to be in lb', async () => {
  useWorkoutSession.getState().startSession('W', session().exercises, 1, 1)
  await render(<ActiveWorkout />)
  await choose('kg')
  const field = () => screen.getByLabelText(WEIGHT_FIELD)
  await typeOnPad(field(), '100')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
  await arrive('lbs')
  expect(reads(field())).toBe('220.5')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('a weigh-in typed as kg is shown in lb when that arrives, and saves the same weight', async () => {
  await render(<Weight />)
  await choose('kg')
  await act(async () => { fireEvent.press(await screen.findByRole('button', { name: 'Enter my weight' })) })
  for (const key of ['1', '0', '0']) await fireEvent.press(screen.getByRole('button', { name: key }))
  expect(screen.getByLabelText('weight, kg').props.accessibilityValue.text).toBe('100')
  await arrive('lbs')
  expect(screen.getByLabelText('weight, lb').props.accessibilityValue.text).toBe('220.5')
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
  for (const key of ['1', '0', '0']) await fireEvent.press(screen.getByRole('button', { name: key }))
  expect(screen.getByLabelText('weight, kg').props.accessibilityValue.text).toBe('100')
  await arrive('lbs')
  await view.rerender(sheet(200))
  expect(screen.getByLabelText('weight, lb').props.accessibilityValue.text).toBe('220.5')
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
  await render(<Weight />)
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
  await typeOnPad(screen.getByLabelText('Weight'), '100')
  await arrive('lbs')
  expect(reads(screen.getByLabelText('Weight'))).toBe('220.5')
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
  await typeOnPad(field(), '5')
  await arrive('lbs')
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].distance).toBeCloseTo(5000, 3)
  expect(reads(field())).toBe('3.11')
})

it('a set typed as kg reads the same after a restart that finds the account in lb', async () => {
  useAuthStore.setState({ user: { id: 1, email: 'a@b.c' }, isAuthenticated: true, isHydrated: true } as never)
  useServerStore.setState({ isHydrated: true, serverUrl: '' })
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  useWorkoutSession.getState().startSession('W', session().exercises, 1, 1)
  const view = await render(<ActiveWorkout />)
  await choose('kg')
  await typeOnPad(screen.getByLabelText(WEIGHT_FIELD), '100')
  await act(async () => { await new Promise((r) => setTimeout(r, 1000)) })
  await view.unmount()
  // A new run of the app: the session comes back from the phone.
  useWorkoutSession.setState({ session: null, isHydrated: false })
  await act(async () => { await useWorkoutSession.getState().hydrate() })
  await arrive('lbs')
  await render(<ActiveWorkout />)
  expect(reads(screen.getByLabelText(WEIGHT_FIELD))).toBe('220.5')
  expect(stored()).toBeCloseTo(100 * LB_PER_KG, 6)
})

it('does not put the question over a page that failed to load', async () => {
  jest.spyOn(client.weightAPI, 'list').mockRejectedValue(new Error('down'))
  jest.spyOn(client.weightAPI, 'stats').mockRejectedValue(new Error('down'))
  await render(<Weight />)
  await act(async () => { await new Promise((r) => setTimeout(r, ASK_AFTER_MS + 300)) })
  expect(screen.queryByText(QUESTION)).toBeNull()
})
