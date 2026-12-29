// A new lifter's first exercises: looked at before the clock runs, then one hint at a time.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, type ActiveSession, type ActiveSessionExercise, type ActiveSessionSet } from '@lyftr/shared'
import { typeOnPad } from '../../../testing/pad'
import { useLastSets, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { GymModeWorkout } from '../GymModeWorkout'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
  usePathname: () => '/workouts/active',
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}))

const sets = (n: number, over: Partial<ActiveSessionSet> = {}): ActiveSessionSet[] =>
  Array.from({ length: n }, (_, i) => ({ set_number: i + 1, target_reps: 10, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false, ...over }))
const exercise = (id: number, name: string, s = sets(3), over: object = {}): ActiveSessionExercise => ({
  exercise_id: id,
  exercise: { id, name, muscle_group: 'quadriceps', secondary_muscles: [], category: 'strength', equipment: 'machine', description: '', ...over } as never,
  notes: '', rest_seconds: 90, sets: s,
})
const EARLIER = new Date(Date.UTC(2026, 0, 5, 9)).toISOString()
function open(exercises: ActiveSessionExercise[], over: Partial<ActiveSession> = {}) {
  const session: ActiveSession = { name: 'Day 1', started_at: EARLIER, tz_offset_minutes: 0, finished_before: 0, experience: 'new', exercises, ...over }
  useWorkoutSession.setState({ session, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  return render(<GymModeWorkout />)
}
const two = (over?: Partial<ActiveSession>) => open([exercise(1, 'Leg Press'), exercise(2, 'Plank', sets(2, { target_reps: 0, target_duration: 20 }), { equipment: 'body-only', tracking_type: 'time' })], over)
const store = () => useWorkoutSession.getState()
const main = () => screen.getByTestId('gym-main-button')
const press = () => fireEvent.press(main())
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })
const hint = () => screen.getByTestId('gym-first-set')

beforeEach(async () => {
  jest.useFakeTimers()
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, weight_unit: 'lbs', rest_enabled: true, workout_layout: 'gym' } }))
  useLastSets.setState({ last: {}, known: true })
})
afterEach(async () => {
  await act(async () => { store().cancelSession() })
  jest.useRealTimers()
})

it('shows the exercise first, with our own lines and no clock, and the clock starts at "I\'m set up"', async () => {
  await two()
  expect(screen.getByText('Exercise 1 of 2')).toBeTruthy()
  expect(screen.getAllByTestId('how-to-step')).toHaveLength(3)
  expect(screen.queryByTestId('gym-clock')).toBeNull()
  expect(main()).toHaveTextContent("I'm set up")
  await press()
  expect(store().session!.started_at).not.toBe(EARLIER)
  expect(screen.getByTestId('gym-clock')).toBeTruthy()
})

it('the first set has one hint, the one the button does, on a page that stays as it is after it', async () => {
  // What stands on the page: nothing may arrive or go as the first set is logged, or the plate jumps.
  const page = () => ['gym-set-bar', 'gym-undo', 'gym-view', 'gym-info-line', 'gym-slot'].map((id) => !!screen.queryByTestId(id))
  await two()
  await press()
  expect(page()).toEqual([true, true, true, true, true])
  expect(screen.getByLabelText('More options')).toBeTruthy()
  expect(screen.getByTestId('gym-set-of')).toHaveTextContent('Set 1 of 3')
  expect(hint()).toHaveTextContent('How heavy?Start light. After 10 you should feel you could do 2 or 3 more.')
  expect(main()).toHaveTextContent('Enter the weight')
  await press()
  await typeOnPad(null, '90')
  // Typing is not lifting: the button puts the keys away and logs nothing.
  expect(main()).toHaveTextContent('OK')
  await press()
  expect(store().session!.exercises[0].sets[0].completed).toBe(false)
  expect(hint()).toHaveTextContent('Do 10, then tap here.')
  expect(main()).toHaveTextContent('Set 1 done')
  await press()
  expect(store().session!.exercises[0].sets[0]).toMatchObject({ completed: true, actual_weight: 90 })
  expect(page()).toEqual([true, true, true, true, true])
})

it('each exercise is looked at once, and only the first starts the clock', async () => {
  await two()
  await press()
  const began = store().session!.started_at
  await wait(60_000)
  await act(async () => { store().setGymState('exercise', 1, 0) })
  expect(screen.getByText('Exercise 2 of 2')).toBeTruthy()
  await press()
  expect(store().session!.started_at).toBe(began)
  expect(hint()).toHaveTextContent('Get into position, then tap to start. Hold for 0:20.')
  await act(async () => { store().setGymState('exercise', 0, 0) })
  expect(screen.queryByTestId('look-first')).toBeNull()
})

it('a workout whose first exercise needed no look keeps its start when the next one is looked at', async () => {
  useLastSets.setState({ last: { 1: { sets: [{ reps: 10, weight: 90 }] } } as never, known: true })
  await open([exercise(1, 'Leg Press', sets(3, { target_weight: 90 })), exercise(2, 'Lunge')], { finished_before: 1 })
  expect(screen.queryByTestId('look-first')).toBeNull()
  await press()
  expect(store().session!.exercises[0].sets[0].completed).toBe(true)
  expect(store().session!.looked ?? []).toEqual([])
  await act(async () => { store().setGymState('exercise', 1, 0) })
  expect(screen.getByTestId('look-first')).toBeTruthy()
  await press()
  expect(store().session!.looked).toEqual([2])
  expect(store().session!.started_at).toBe(EARLIER)
})

it('an exercise taken out comes back also after the next one was looked at', async () => {
  await two({ client_id: 'c' })
  let undo: void | (() => void)
  await act(async () => { undo = store().removeExercise(0) })
  await press()
  expect(store().session!.started_at).not.toBe(EARLIER)
  await act(async () => { undo?.() })
  expect(store().session!.exercises).toHaveLength(2)
})

it('a hold says when its time is reached, and goes on until it is stopped', async () => {
  await two()
  await press()
  await act(async () => { store().setGymState('exercise', 1, 0) })
  await press()
  await press()
  await wait(5_000)
  expect(main()).toHaveTextContent('Stop at 0:05')
  await wait(17_000)
  expect(main()).toHaveTextContent('Done! Stop at 0:22')
})

it('says on the card that it is one half of a superset', async () => {
  await two()
  expect(screen.queryByTestId('gym-superset-line')).toBeNull()
  await act(async () => { useWorkoutSession.setState(({ session: s }) => ({ session: { ...s!, exercises: s!.exercises.map((e) => ({ ...e, superset_group: 1 })) } })) })
  expect(screen.getByTestId('look-first')).toBeTruthy()
  expect(screen.getByTestId('gym-superset-line')).toHaveTextContent(/^Superset with .+No rest between$/)
})

it('after a set without a weight the next one does not ask again', async () => {
  await two()
  await press()
  await press()
  await wait(1000)
  await press()
  await wait(1000)
  expect(main()).toHaveTextContent('Log without weight')
  await press()
  await wait(1000)
  // Its rest runs; then it is the set, with no question about the weight.
  expect(main()).toHaveTextContent('Start set 2')
  await press()
  expect(main()).toHaveTextContent('Set 2 done')
})

it('the unit changes beside the weight being typed, and the number typed stays', async () => {
  const update = jest.spyOn(useSettingsStore.getState(), 'update')
  await two()
  await press()
  await press()
  await typeOnPad(null, '20')
  await fireEvent.press(screen.getByLabelText('Weight in lb. Change to kg'))
  expect(update).toHaveBeenCalledWith({ weight_unit: 'kg' })
  expect(store().session!.exercises[0].sets[0].actual_weight).toBeCloseTo(44.09, 1)
})

it.each([
  ['someone who has lifted', { experience: 'some' }],
  ['a new lifter after their first workouts', { finished_before: 3 }],
  ['an exercise already begun', { exercises: [exercise(1, 'Leg Press', [{ ...sets(1)[0], completed: true }, ...sets(2)])] }],
])('is not there for %s', async (_who, over) => {
  await two(over as Partial<ActiveSession>)
  expect(screen.queryByTestId('look-first')).toBeNull()
})

it('is not there for an exercise done before', async () => {
  useLastSets.setState({ last: { 1: { sets: [{ reps: 10, weight: 90 }] } } as never, known: true })
  await two({ finished_before: 1 })
  expect(screen.queryByTestId('look-first')).toBeNull()
})

it('keeps the rest counting down on the page before the next exercise', async () => {
  await open([exercise(1, 'Leg Press', sets(1, { target_weight: 90 })), exercise(2, 'Lunge')])
  await press()
  await press()
  await act(async () => { store().setGymState('exercise', 1, 0) })
  expect(screen.getByTestId('look-first')).toBeTruthy()
  expect(screen.getByTestId('gym-rest-clock')).toHaveTextContent('1:30')
  await wait(10_000)
  expect(screen.getByTestId('gym-rest-clock')).toHaveTextContent('1:20')
  await fireEvent.press(screen.getByLabelText('Skip'))
  expect(screen.queryByTestId('gym-rest-clock')).toBeNull()
})

it('"Next" after an exercise\'s last set keeps the rest on the page before the next one', async () => {
  await open([exercise(1, 'Leg Press', sets(1, { target_weight: 90 })), exercise(2, 'Lunge')])
  await press()
  await press()
  await wait(1000)
  expect(main()).toHaveTextContent('Next exercise')
  await press()
  expect(screen.getByTestId('look-first')).toBeTruthy()
  expect(screen.getByTestId('gym-rest-clock')).toHaveTextContent('1:29')
})
