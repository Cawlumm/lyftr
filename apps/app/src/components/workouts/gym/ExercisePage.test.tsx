import * as finishModule from '../../../lib/finishWorkout'
// The promises of the design's check script that live on this page.
import { StyleSheet } from 'react-native'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { i18n, type ActiveSession, type ActiveSessionExercise, type ActiveSessionSet } from '@lyftr/shared'
import { useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { haptic } from '../../../lib/haptics'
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
  Array.from({ length: n }, (_, i) => ({ set_number: i + 1, target_reps: 8, target_weight: 185, actual_reps: 8, actual_weight: 185, completed: false, ...over }))
const exercise = (id: number, name: string, s: ActiveSessionSet[], extra: Partial<ActiveSessionExercise> = {}, tracking_type?: string): ActiveSessionExercise => ({
  exercise_id: id,
  exercise: { id, name, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '', tracking_type } as never,
  notes: '', rest_seconds: 120, sets: s, ...extra,
})

function open(...exercises: ActiveSessionExercise[]) {
  const session: ActiveSession = { name: 'Push A', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises }
  useWorkoutSession.setState({ session, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  return render(<GymModeWorkout />)
}
const two = () => open(exercise(1, 'Bench Press', sets(4)), exercise(2, 'Overhead Press', sets(3)))
const store = () => useWorkoutSession.getState()
const done = (ex = 0) => store().session!.exercises[ex].sets.map((s) => s.completed)
const main = () => screen.getByTestId('gym-main-button')
const press = () => fireEvent.press(main())
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })

beforeEach(async () => {
  jest.useFakeTimers()
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, weight_unit: 'lbs', rest_enabled: true } }))
})
afterEach(async () => {
  await act(async () => { store().cancelSession() })
  jest.useRealTimers()
})

describe('the main button', () => {
  it('says what it will do, keeps one height, and stands outside what scrolls', async () => {
    await two()
    const heights = new Set<number>()
    const words: string[] = []
    for (let i = 0; i < 5; i++) {
      heights.add(StyleSheet.flatten(main().props.style).height as number)
      words.push(main().props.accessibilityLabel)
      await press()
      await wait(1000)
    }
    expect(heights.size).toBe(1)
    expect(words[0]).toBe('Set 1 done, 185 lb × 8')
    expect(words.slice(4)).toEqual(['Next: Overhead Press'])
  })

  it('counts eight presses in one frame as seven sets and one move on', async () => {
    await two()
    const button = main()
    await act(async () => { for (let i = 0; i < 8; i++) button.props.onClick?.({ nativeEvent: {} }) })
    expect(done()).toEqual([true, true, true, true])
    expect(done(1)).toEqual([true, true, true])
    expect(screen.getByText('Finish workout')).toBeTruthy()
  })

  it('buzzes a set, and doubly the last of an exercise', async () => {
    const commit = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    const success = jest.spyOn(haptic, 'success').mockImplementation(() => {})
    await open(exercise(1, 'Bench Press', sets(2)))
    await press()
    expect([commit.mock.calls.length, success.mock.calls.length]).toEqual([1, 0])
    await press()
    expect([commit.mock.calls.length, success.mock.calls.length]).toEqual([1, 1])
    commit.mockRestore(); success.mockRestore()
  })
})

describe('rest', () => {
  it('never takes the screen: the next set ends it and starts its own', async () => {
    await two()
    expect(screen.getByText('Rest 2:00')).toBeTruthy()
    await press()
    await wait(113_000)
    expect(screen.getByTestId('gym-set-plate')).toBeTruthy()
    expect(screen.getByTestId('gym-rest-clock').props.children).toBe('0:07')
    expect(screen.getByTestId('gym-rim', { includeHiddenElements: true })).toBeTruthy()
    await press()
    expect([store().restSetIdx, screen.getByTestId('gym-rest-clock').props.children]).toEqual([1, '2:00'])
    await fireEvent.press(screen.getByLabelText('Pause rest timer'))
    expect(store().restPausedRemainingMs).not.toBeNull()
    await fireEvent.press(screen.getByLabelText('Extend rest by 15 seconds'))
    await fireEvent.press(screen.getByLabelText('Skip'))
    expect(screen.getByText('Rest 2:00')).toBeTruthy()
  })

  it('says it is over when it runs out', async () => {
    await two()
    await press()
    await wait(120_500)
    expect(screen.getByText('Rested. Whenever you are ready.')).toBeTruthy()
  })
})

describe('the row under it', () => {
  it('undo takes the last set back, from wherever one is, with the rest it had ended', async () => {
    await two()
    await press()
    await wait(36_000)
    await press()
    await wait(1100)
    await fireEvent.press(screen.getByLabelText('Next exercise'))
    await fireEvent.press(screen.getByLabelText('Undo'))
    expect([store().gymExIdx, store().gymSetIdx, ...done()]).toEqual([0, 1, true, false, false, false])
    expect(screen.getByTestId('gym-rest-clock').props.children).toBe('1:23')
    expect(screen.getByText('Set 2 done')).toBeTruthy()
  })

  it('has nothing to undo before a set', async () => {
    await two()
    expect(screen.getByLabelText('Undo').props.accessibilityState.disabled).toBe(true)
    await fireEvent.press(screen.getByLabelText('Add set'))
    expect(done()).toHaveLength(5)
    await fireEvent.press(screen.getByLabelText('How to'))
    expect(store().gymPhase).toBe('exercise-info')
  })

  it('changing a done set changes only it and keeps it done', async () => {
    await open(exercise(1, 'Bench Press', sets(4)))
    for (let i = 0; i < 3; i++) await press()
    await fireEvent.press(screen.getByLabelText(/^Set 2, done/))
    await fireEvent.press(screen.getByLabelText('Increase reps'))
    expect(screen.getByText('Back to set 4')).toBeTruthy()
    expect(screen.queryByLabelText('Undo')).toBeNull()
    for (const name of ['Not done', 'Warm-up', 'Effort', 'Remove']) expect(screen.getByLabelText(name)).toBeTruthy()
    await press()
    expect(store().session!.exercises[0].sets.map((s) => [s.actual_reps, s.completed])).toEqual([[8, true], [9, true], [8, true], [8, false]])
    expect(screen.getByText('Set 4 done')).toBeTruthy()
  })
})

describe('swap', () => {
  it('opens the picker on the same muscle, for today only', async () => {
    await two()
    await fireEvent.press(screen.getByLabelText('Swap exercise'))
    expect(screen.getByText('Swap Bench Press')).toBeTruthy()
    expect(screen.getByText('For today only. Your program stays as it is.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Chest', selected: true })).toBeTruthy()
  })

  it('has nothing to swap once every set is done', async () => {
    await open(exercise(1, 'Bench Press', sets(2, { completed: true })))
    expect(screen.getByLabelText('Swap exercise').props.accessibilityState.disabled).toBe(true)
  })
})

describe('the plate and the bar', () => {
  it('enters a first weight once for every set', async () => {
    await open(exercise(1, 'Leg Press', sets(3, { actual_weight: 0, target_weight: 0 })))
    await press()
    expect(done()).toEqual([false, false, false])
    expect(screen.getByText('Log without weight')).toBeTruthy()
    await fireEvent.changeText(screen.getByLabelText('Weight'), '140')
    await press()
    expect(store().session!.exercises[0].sets.map((s) => [s.actual_weight, s.completed])).toEqual([[140, true], [140, false], [140, false]])
  })

  it('logs without a weight on a second press', async () => {
    await open(exercise(1, 'Leg Press', sets(2, { actual_weight: 0, target_weight: 0 })))
    await press()
    await wait(1000)
    await press()
    expect(done()).toEqual([true, false])
  })

  it('steps a held grip from the set as it is now', async () => {
    await two()
    await fireEvent(screen.getByLabelText('Increase weight'), 'longPress')
    await wait(330)
    await fireEvent(screen.getByLabelText('Increase weight'), 'pressOut')
    expect(store().session!.exercises[0].sets.map((s) => s.actual_weight)).toEqual([205, 205, 205, 205])
  })

  it('packs the done plates when there are more than six, and steps back through them', async () => {
    await open(exercise(1, 'Back Squat', sets(8)))
    for (let i = 0; i < 4; i++) await press()
    const bar = () => within(screen.getByTestId('gym-set-bar'))
    expect(bar().getByText('4 done')).toBeTruthy()
    expect(bar().getByText('3 to go')).toBeTruthy()
    await fireEvent.press(bar().getByLabelText('4 done'))
    expect(store().gymSetIdx).toBe(3)
    // The one being changed stands alone, so the pack holds three.
    await fireEvent.press(bar().getByLabelText('3 done'))
    expect(store().gymSetIdx).toBe(2)
    expect(screen.getByText('Back to set 5')).toBeTruthy()
  })

  it('a superset takes turns on one bar: no rest before B, straight back to B after the round', async () => {
    await open(
      exercise(1, 'Bench Press', sets(2), { superset_group: 1 }),
      exercise(2, 'Barbell Row', sets(2), { superset_group: 1 }),
    )
    await press()
    expect([store().gymExIdx, store().restEndsAt]).toEqual([1, null])
    await press()
    expect([store().gymExIdx, store().restEndsAt != null]).toEqual([0, true])
    await press()
    expect([store().gymExIdx, store().restEndsAt]).toEqual([1, null])
  })

  it('at sixteen sets and four moves on, ends at Finish, which saves with no question', async () => {
    await open(exercise(1, 'A', sets(4)), exercise(2, 'B', sets(3)), exercise(3, 'C', sets(3)), exercise(4, 'D', sets(3)), exercise(5, 'E', sets(3)))
    for (let i = 0; i < 16 + 4; i++) await press()
    expect(store().session!.exercises.flatMap((e) => e.sets).every((s) => s.completed)).toBe(true)
    const finish = jest.spyOn(finishModule, 'finishWorkout').mockReturnValue(new Promise(() => {}))
    // Not at once: a double tap on the last set is not an answer to Finish.
    await wait(800)
    await press()
    await wait(1000)
    expect(finish).toHaveBeenCalledTimes(1)
  })
})
