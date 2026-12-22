import { Profiler, createElement } from 'react'
import { AccessibilityInfo } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, type ActiveSession, type ExerciseBests } from '@lyftr/shared'
import { useBests, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { GymModeWorkout } from '../GymModeWorkout'
import * as SetFieldsModule from '../SetFields'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
  usePathname: () => '/workouts/active',
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const row = (id: number, name: string, sets: number, weight: number) => ({
  exercise_id: id,
  exercise: { id, name, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '' },
  notes: '', rest_seconds: 90,
  sets: Array.from({ length: sets }, (_, i) => ({ set_number: i + 1, target_reps: 8, target_weight: weight, actual_reps: 8, actual_weight: weight, completed: false })),
})
const session = (): ActiveSession => ({
  name: 'Push A', started_at: new Date().toISOString(), tz_offset_minutes: 0,
  exercises: [row(1, 'Bench Press', 2, 190), row(2, 'Overhead Press', 2, 95)],
})
const held = (weight: number): ExerciseBests => ({
  exercise_id: 1, name: 'Bench Press', equipment: 'barbell', bodyweight: false,
  best_set: { weight, reps: 8, day: '2026-01-01' }, heaviest: weight, sets_4: 1, sets_12: 1, sets_52: 1,
})
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })
const press = () => fireEvent.press(screen.getByTestId('gym-main-button'))
const state = () => useWorkoutSession.getState()
const spoken = () => jest.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.map((c) => c[0]).join(' | ')

beforeEach(async () => {
  jest.useFakeTimers()
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {}).mockClear()
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, rest_enabled: true, less_motion: false, weight_unit: 'lbs', workout_layout: 'gym' } }))
  useBests.setState({ bests: [held(185)], sync: async () => {} })
  useWorkoutSession.setState({ session: session(), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
})
afterEach(() => {
  state().cancelSession()
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('a new best', () => {
  it('shows what it is and what it was, once for the exercise, and says so', async () => {
    const view = await render(<GymModeWorkout />)
    await press()
    expect(screen.getByTestId('gym-best-moment', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText('190', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText('× 8', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText('was 185 × 8', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByTestId('gym-best-line')).toHaveTextContent('Best yet: 190 × 8')
    expect(spoken()).toContain('Your best yet')
    // The set was logged at the tap, and the plate stays cream on the bar.
    expect(state().session!.exercises[0].sets[0].completed).toBe(true)
    await wait(2000)
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    await press()
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    await view.unmount()
  })

  it('ends with the next tap, which logs', async () => {
    useWorkoutSession.setState({ session: { ...session(), exercises: [row(1, 'Bench Press', 3, 190), row(2, 'Overhead Press', 2, 95)] } })
    const view = await render(<GymModeWorkout />)
    await press()
    await press()
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    expect(state().session!.exercises[0].sets.map((s) => s.completed)).toEqual([true, true, false])
    await view.unmount()
  })

  it.each([
    ['nothing is held', () => useBests.setState({ bests: null })],
    ['it beats nothing', () => useBests.setState({ bests: [held(200)] })],
    ['it is a warm-up', () => state().setWarmup(0, 0, true)],
  ])('stays silent when %s', async (_, arrange) => {
    arrange()
    const view = await render(<GymModeWorkout />)
    await press()
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    expect(spoken()).not.toContain('best')
    await view.unmount()
  })
})

describe('an exercise done', () => {
  beforeEach(() => useBests.setState({ bests: null }))
  const finishBench = async () => { await press(); await wait(1000); await press() }

  it('closes its plates up with the result, and shows the next lift, which the button or the plate goes on to', async () => {
    const view = await render(<GymModeWorkout />)
    await finishBench()
    expect(screen.getByTestId('gym-bar-closed')).toHaveTextContent(/Bench Press done.*190 × 8/)
    expect(screen.getByTestId('gym-exercise-switcher')).toHaveTextContent('Overhead Press')
    expect(screen.getByTestId('gym-main-button')).toHaveTextContent('Next: Overhead Press')
    expect(spoken()).toContain('Bench Press done')
    // Nothing moved yet: the next tap does.
    expect(state().gymExIdx).toBe(0)
    await wait(1000)
    await fireEvent.press(screen.getByTestId('gym-next-plate'))
    expect([state().gymExIdx, state().gymSetIdx]).toEqual([1, 0])
    expect(screen.queryByTestId('gym-bar-closed')).toBeNull()
    await view.unmount()
  })

  it('opens again by its plates, and Undo still takes back its last set', async () => {
    const view = await render(<GymModeWorkout />)
    await finishBench()
    await fireEvent.press(screen.getByTestId('gym-bar-closed'))
    expect(screen.queryByTestId('gym-bar-closed')).toBeNull()
    expect(screen.getByTestId('gym-exercise-switcher')).toHaveTextContent('Bench Press')
    await fireEvent.press(screen.getByLabelText('Undo'))
    expect(state().session!.exercises[0].sets.map((s) => s.completed)).toEqual([true, false])
    await view.unmount()
  })

  it('adds a set to the lift it shows', async () => {
    const view = await render(<GymModeWorkout />)
    await finishBench()
    await fireEvent.press(screen.getByLabelText('Add set'))
    expect(state().session!.exercises.map((e) => e.sets.length)).toEqual([2, 3])
    expect(state().gymExIdx).toBe(1)
    await view.unmount()
  })
})

describe('the list', () => {
  beforeEach(() => {
    useBests.setState({ bests: null })
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
  })

  it('goes on to the next exercise by itself after the last set, with no tap for it', async () => {
    const view = await render(<GymModeWorkout />)
    await press()
    await wait(1000)
    await press()
    expect([state().gymExIdx, state().gymSetIdx]).toEqual([1, 0])
    expect(screen.getByTestId('gym-main-button')).toHaveTextContent('Set 1 done')
    await view.unmount()
  })

  it('ticks and un-ticks any set, and the button follows a number that is tapped', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Complete set 2, Overhead Press'))
    expect(state().session!.exercises[1].sets[1].completed).toBe(true)
    await fireEvent.press(screen.getByLabelText('Completed set 2, Overhead Press'))
    expect(state().session!.exercises[1].sets[1].completed).toBe(false)
    await fireEvent(screen.getByLabelText('Weight, set 2, Bench Press'), 'focus')
    expect(screen.getByTestId('gym-main-button')).toHaveTextContent('Set 2 done')
    await view.unmount()
  })

  it('redraws the ticked row, not every row', async () => {
    useWorkoutSession.setState({ session: { ...session(), exercises: [row(1, 'Bench Press', 4, 190), row(2, 'Overhead Press', 4, 95)] } })
    const drawn: string[] = []
    const Real = SetFieldsModule.SetFields
    jest.replaceProperty(SetFieldsModule as { SetFields: unknown }, 'SetFields', ((props: Parameters<typeof Real>[0]) => {
      drawn.push(props.labels!.weight!)
      return createElement(Profiler, { id: 'f', onRender: () => {} }, createElement(Real, props))
    }))
    const view = await render(<GymModeWorkout />)
    drawn.length = 0
    await fireEvent.press(screen.getByLabelText('Complete set 3, Overhead Press'))
    // The ticked row, the one the button moves to, and the one it leaves.
    expect(new Set(drawn).size).toBeLessThanOrEqual(3)
    await view.unmount()
  })
})

it('less movement in workouts takes the flight and the threads off a best and keeps the plate', async () => {
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, less_motion: true } }))
  const view = await render(<GymModeWorkout />)
  await press()
  expect(screen.getByTestId('gym-plate-best', { includeHiddenElements: true })).toBeTruthy()
  await wait(1150)
  expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
  await view.unmount()
})
