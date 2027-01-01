// The workout's pad: what follows what for each tracking type, and the plate and foot around it.
import { AccessibilityInfo, Keyboard } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, uuidV4, type ActiveSession, type ActiveSessionSet } from '@lyftr/shared'
import { useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { reads, typeOnPad } from '../../../testing/pad'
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

function open(tracking_type: string, over: Partial<ActiveSessionSet> = {}, equipment = 'barbell') {
  const set = { set_number: 1, target_reps: 8, target_weight: 185, actual_reps: 8, actual_weight: 185, completed: false, ...over }
  const session: ActiveSession = {
    name: 'A', started_at: new Date().toISOString(), tz_offset_minutes: 0,
    exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Lift', muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment, description: '', tracking_type } as never, notes: '', rest_seconds: 90, sets: [{ ...set, uid: uuidV4() }, { ...set, set_number: 2, uid: uuidV4() }] }],
  }
  useWorkoutSession.setState({ session, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  return render(<GymModeWorkout />)
}
const main = () => screen.getByTestId('gym-main-button')
const says = () => main().props.accessibilityLabel as string
const first = () => useWorkoutSession.getState().session!.exercises[0].sets[0]
const number = (f: string) => screen.getByTestId(`gym-number-${f}`)

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, weight_unit: 'lbs', rest_enabled: true, workout_layout: 'gym' } }))
})
afterEach(() => useWorkoutSession.getState().cancelSession())

it('goes from the weight to the reps also when they have a value, then logs', async () => {
  await open('weight_reps')
  await typeOnPad(number('weight'), '265')
  expect(says()).toBe('Next, reps')
  await fireEvent.press(main())
  expect(says()).toContain('Set 1 done')
  await fireEvent.press(main())
  expect(first()).toMatchObject({ actual_weight: 265, actual_reps: 8, completed: true })
  expect(screen.queryByTestId('number-pad')).toBeNull()
})

it('starting at the reps says the set is done at once', async () => {
  await open('weight_reps')
  await typeOnPad(number('reps'), '6')
  expect(says()).toContain('Set 1 done')
})

it('the foot keeps its button: undo gives its place to "put away", and what was typed stays', async () => {
  await open('weight_reps')
  const height = () => JSON.stringify(main().props.style)
  const before = height()
  await typeOnPad(number('weight'), '200')
  expect(height()).toBe(before)
  expect(screen.queryByTestId('gym-undo')).toBeNull()
  expect(screen.queryByTestId('gym-view')).toBeNull()
  await fireEvent.press(screen.getByLabelText('Put the keys away'))
  expect(screen.queryByTestId('number-pad')).toBeNull()
  expect(screen.getByTestId('gym-undo')).toBeTruthy()
  expect(first().actual_weight).toBe(200)
  expect(reads(number('weight'))).toBe('200')
})

it('walks distance, then time', async () => {
  await open('distance_time', { target_weight: 0, actual_weight: 0, target_reps: 0, actual_reps: 0 }, 'none')
  await typeOnPad(number('distance'), '2')
  expect(says()).toBe('Next, time')
  await fireEvent.press(main())
  await typeOnPad(null, '130')
  expect(reads(number('duration'))).toBe('1:30')
  expect(first().duration).toBe(90)
  expect(says()).toContain('Set 1 done')
})

it('a hold typed by hand is logged by the same button', async () => {
  await open('time', { target_weight: 0, actual_weight: 0, target_reps: 0, actual_reps: 0 }, 'body only')
  expect(says()).toBe('Start the hold')
  await typeOnPad(number('duration'), '45')
  expect(says()).toContain('Set 1 done')
  await fireEvent.press(main())
  expect(first()).toMatchObject({ duration: 45, completed: true })
})

it('a weight added to the body goes on to the reps; body weight alone has one number', async () => {
  await open('weight_reps', { target_weight: 0, actual_weight: 0 }, 'body only')
  await typeOnPad(number('weight'), '25')
  expect(says()).toBe('Next, reps')
})

it('the list types on the same pad with the same walk', async () => {
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
  await open('weight_reps')
  await typeOnPad(screen.getAllByLabelText(/^Weight.*set 1/i)[0], '205')
  expect(says()).toBe('Next, reps')
  await fireEvent.press(main())
  await typeOnPad(null, '5')
  await fireEvent.press(main())
  expect(first()).toMatchObject({ actual_weight: 205, actual_reps: 5, completed: true })
})

it('a time is typed as h mm ss: 905 is 9:05', async () => {
  await open('time', { actual_reps: 0, actual_weight: 0, duration: 0 }, 'body only')
  await typeOnPad(number('duration'), '905')
  expect(first().duration).toBe(545)
  expect(reads(number('duration'))).toBe('9:05')
})

it('a distance takes two decimals: 5.25', async () => {
  await open('distance_time', { actual_reps: 0, actual_weight: 0, distance: 0 }, 'body only')
  await typeOnPad(number('distance'), '5.25')
  expect(reads(number('distance'))).toBe('5.25')
  expect(first().distance).toBeCloseTo(8449.056)
})

// The pad says where one number ends and the next begins, which the sets to come depend on.
it('a triple typed over a corrected weight brings the old one back on no later set', async () => {
  await open('weight_reps', { actual_weight: 220, target_weight: 0, target_reps: 10, actual_reps: 10 })
  const loads = () => useWorkoutSession.getState().session!.exercises[0].sets.map((s) => [s.actual_reps, s.actual_weight])
  await typeOnPad(number('weight'), '130')
  await fireEvent.press(main())
  await typeOnPad(null, '3')
  expect(loads()).toEqual([[3, 130], [10, 130]])
  await typeOnPad(number('weight'), '225')
  expect(loads()).toEqual([[3, 225], [10, 130]])
})

it('a screen reader that goes to a field makes its row the one in hand once the keyboard is up', async () => {
  const reader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true)
  const shown: (() => void)[] = []
  const listening = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, run: () => void) => { if (/Show$/.test(name)) shown.push(run); return { remove: () => {} } }) as never)
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
  await open('weight_reps')
  await fireEvent(screen.getAllByLabelText(/^Weight/)[1], 'focus')
  await act(async () => { shown.forEach((run) => run()) })
  expect(useWorkoutSession.getState().gymSetIdx).toBe(1)
  listening.mockRestore()
  reader.mockResolvedValue(false)
})

it('a tap beside the numbers puts the keys away; one on a browser\'s field does not', async () => {
  await open('weight_reps')
  await fireEvent.press(number('weight'))
  const claims = (target: unknown) => screen.getByTestId('gym-plate-area').props.onStartShouldSetResponder({ nativeEvent: { target } })
  expect([claims(7), claims({ tagName: 'DIV' }), claims({ tagName: 'INPUT' })]).toEqual([true, true, false])
})
