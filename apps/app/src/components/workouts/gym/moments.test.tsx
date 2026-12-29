import { Profiler, createElement } from 'react'
import { AccessibilityInfo } from 'react-native'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { i18n, type ActiveSession, type ExerciseBests } from '@lyftr/shared'
import { useBests, useLastSets, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import * as finishModule from '../../../lib/finishWorkout'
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
// Another set: its rest is ended by the first tap, and the second logs it.
const log = async () => { await wait(1000); await press(); await wait(1000); await press() }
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
    expect(within(screen.getByTestId('gym-best-moment', { includeHiddenElements: true })).getByText('190', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText('× 8', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByText('was 185 × 8', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByTestId('gym-best-line')).toHaveTextContent('Best yet: 190 × 8')
    expect(spoken()).toContain('Your best yet')
    // The set was logged at the tap, and the plate stays cream on the bar.
    expect(state().session!.exercises[0].sets[0].completed).toBe(true)
    await wait(2000)
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    await log()
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    await view.unmount()
  })

  it('ends with the next tap, which starts the next set', async () => {
    useWorkoutSession.setState({ session: { ...session(), exercises: [row(1, 'Bench Press', 3, 190), row(2, 'Overhead Press', 2, 95)] } })
    const view = await render(<GymModeWorkout />)
    await press()
    await wait(500)
    await press()
    expect(screen.queryByTestId('gym-best-moment', { includeHiddenElements: true })).toBeNull()
    await wait(500)
    await press()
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
  const finishBench = async () => { await press(); await log() }

  it('closes its plates up with the result, and shows the next lift, which the button or the plate goes on to', async () => {
    const view = await render(<GymModeWorkout />)
    await finishBench()
    expect(screen.getByTestId('gym-bar-closed')).toHaveTextContent(/Bench Press done.*190 × 8/)
    expect(screen.getByTestId('gym-exercise-switcher')).toHaveTextContent('Overhead Press')
    expect(screen.getByTestId('gym-main-button')).toHaveTextContent('Next exercise')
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

  it('adds a set to the lift it shows, from the "+" on its bar', async () => {
    const view = await render(<GymModeWorkout />)
    await finishBench()
    await fireEvent.press(screen.getByTestId('gym-add-set'))
    expect(state().session!.exercises.map((e) => e.sets.length)).toEqual([3, 2])
    expect(state().gymExIdx).toBe(0)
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
    await log()
    expect([state().gymExIdx, state().gymSetIdx]).toEqual([1, 0])
    expect(screen.getByTestId('gym-main-button')).toHaveTextContent('Start set 1')
    await view.unmount()
  })

  it('ticks and un-ticks any set, and the button follows a number that is tapped', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Complete set 2, Overhead Press'))
    expect(state().session!.exercises[1].sets[1].completed).toBe(true)
    await fireEvent.press(screen.getByLabelText('Completed set 2, Overhead Press'))
    expect(state().session!.exercises[1].sets[1].completed).toBe(false)
    // Focus alone (Tab passing through) leaves the button's set; a tap moves it.
    const words = () => screen.getByTestId('gym-main-button').props.accessibilityLabel
    const was = words()
    await fireEvent(screen.getByLabelText('Weight, set 2, Bench Press'), 'focus')
    expect(words()).toBe(was)
    await fireEvent(screen.getByLabelText('Weight, set 2, Bench Press'), 'pressIn')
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

describe('the list beside its board', () => {
  const lastTimes = (weights: number[]) => useLastSets.setState({ last: { 1: { exercise_id: 1, started_at: '2026-01-01T10:00:00Z', sets: weights.map((weight) => ({ reps: 8, weight, duration: 0, distance: 0 })) } } })
  const show = async () => {
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
    useWorkoutSession.setState({ session: { ...session(), exercises: [row(1, 'Bench Press', 3, 190)] } })
    return render(<GymModeWorkout />)
  }

  it('says last time once at the name when the sets were alike', async () => {
    lastTimes([180, 180, 180])
    const view = await show()
    expect(screen.getAllByTestId('last-time')).toHaveLength(1)
    expect(screen.getByTestId('last-time')).toHaveTextContent('last time 180 × 8')
    await view.unmount()
  })

  it('else on a row only where it differs from the one above', async () => {
    lastTimes([180, 175, 170])
    const view = await show()
    expect(screen.getAllByTestId('last-time').map((n) => n.props.children)).toEqual(['180 × 8', '175 × 8', '170 × 8'])
    await view.unmount()
  })

  it('has no empty note field, and shows a note that exists', async () => {
    const view = await show()
    expect(screen.queryByPlaceholderText('Add a note')).toBeNull()
    await act(async () => state().updateExerciseNotes(0, 'seat 4'))
    expect(screen.getByText('seat 4')).toBeTruthy()
    await view.unmount()
  })

  it('on a narrow phone says last time under the row, at its own size', async () => {
    const screenAt = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1 })
    lastTimes([180, 175, 170])
    const view = await show()
    for (const words of screen.getAllByTestId('last-time')) expect(words.props.adjustsFontSizeToFit).toBeFalsy()
    for (const line of screen.getAllByTestId('gym-row-about')) expect(line.props.className.split(' ')).toContain('w-full')
    await view.unmount()
    screenAt.mockRestore()
  })

  it('removes an exercise from its menu only, not beside Add set', async () => {
    const view = await show()
    expect(screen.queryByLabelText('Remove Bench Press')).toBeNull()
    await view.unmount()
  })
})

describe('finishing', () => {
  const finish = () => fireEvent.press(screen.getByLabelText('Finish'))

  it('asks only when sets are open', async () => {
    const view = await render(<GymModeWorkout />)
    await press()
    await finish()
    expect(screen.getByText('Finish with 3 sets open?')).toBeTruthy()
    await view.unmount()
  })

  it('saves at the tap with every set done, and stays with the reason when that fails', async () => {
    jest.spyOn(finishModule, 'finishWorkout').mockRejectedValue(new Error('disk full'))
    useWorkoutSession.setState({ session: { ...session(), exercises: [row(1, 'Bench Press', 1, 190)] } })
    const view = await render(<GymModeWorkout />)
    await press()
    await act(async () => { await finish() })
    expect(finishModule.finishWorkout).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Finish Push A?')).toBeTruthy()
    expect(screen.getByText('Try again')).toBeTruthy()
    expect(state().session).not.toBeNull()
    await view.unmount()
  })
})

it('says last time at the name when only the last set differed, and only that row says its own', async () => {
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
  useLastSets.setState({ last: { 1: { exercise_id: 1, started_at: '2026-01-01T10:00:00Z', sets: [180, 180, 175].map((weight) => ({ reps: 8, weight, duration: 0, distance: 0 })) } } })
  useWorkoutSession.setState({ session: { ...session(), exercises: [row(1, 'Barbell Bench Press - Medium Grip', 3, 190)] } })
  const view = await render(<GymModeWorkout />)
  expect(screen.getAllByTestId('last-time').map((n) => n.props.children)).toEqual(['last time 180 × 8', '175 × 8'])
  // The short name on screen.
  expect(screen.getByText('Barbell Bench Press')).toBeTruthy()
  await view.unmount()
})
