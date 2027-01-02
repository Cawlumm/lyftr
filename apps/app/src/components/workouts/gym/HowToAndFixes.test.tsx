// How to in the place of the plate, the line for a lift never done, and the workout screen's fixes.
import { AccessibilityInfo, StyleSheet } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, type ActiveSession, type ActiveSessionExercise, type ActiveSessionSet } from '@lyftr/shared'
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
  Array.from({ length: n }, (_, i) => ({ set_number: i + 1, target_reps: 8, target_weight: 185, actual_reps: 8, actual_weight: 185, completed: false, ...over }))
const blank = (over: Partial<ActiveSessionSet> = {}) => sets(1, { target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, ...over })
const exercise = (id: number, name: string, s: ActiveSessionSet[], extra: Partial<ActiveSessionExercise> = {}, tracking_type?: string): ActiveSessionExercise => ({
  exercise_id: id,
  exercise: {
    id, name, muscle_group: 'chest', secondary_muscles: ['triceps'], category: 'strength', equipment: 'barbell', description: '', tracking_type,
    instructions: ['Lie back on the bench. Hold the bar wide.', 'Push up.'],
  } as never,
  notes: '', rest_seconds: 120, sets: s, ...extra,
})

function open(...exercises: ActiveSessionExercise[]) {
  const session: ActiveSession = { name: 'Push A', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises }
  useWorkoutSession.setState({ session, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  return render(<GymModeWorkout />)
}
const two = () => open(exercise(1, 'Bench Press', sets(3)), exercise(2, 'Overhead Press', sets(3)))
const store = () => useWorkoutSession.getState()
const set = (ex = 0, i = 0) => store().session!.exercises[ex].sets[i]
const main = () => screen.getByTestId('gym-main-button')
const says = () => main().props.accessibilityLabel as string
const press = () => fireEvent.press(main())
const log = async () => { await wait(1000); await press(); await wait(1000); await press() }
const tap = (label: string | RegExp) => fireEvent.press(screen.getByLabelText(label))
const turn = (actionName: 'next' | 'previous') => fireEvent(screen.getByTestId('gym-exercise-switcher'), 'accessibilityAction', { nativeEvent: { actionName } })
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })

beforeEach(async () => {
  jest.useFakeTimers()
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, weight_unit: 'lbs', rest_enabled: true } }))
  useLastSets.setState({ last: {}, known: false })
})
afterEach(async () => {
  await act(async () => { store().cancelSession() })
  jest.useRealTimers()
})

describe('How to', () => {
  it('lies over the plate, names what the button logs, and closes to the same set', async () => {
    await two()
    await press()
    await wait(1000)
    await tap('How to')
    expect(screen.getByTestId('how-to-view')).toBeTruthy()
    // The catalogue's steps are not shown on a phone.
    expect(screen.queryByText('Lie back on the bench.')).toBeNull()
    expect(main()).toHaveTextContent('Start set 2')
    expect(screen.getByTestId('gym-rest-clock')).toBeTruthy()
    await tap('Skip')
    expect(main()).toHaveTextContent('Set 2 done, 185 × 8')
    await tap('Close')
    expect(screen.queryByTestId('how-to-view')).toBeNull()
    expect([store().gymExIdx, store().gymSetIdx]).toEqual([0, 1])
    expect(main()).toHaveTextContent('Set 2 done')
  })

  it('from the list takes the whole page, with a way out, and gives the list back', async () => {
    await two()
    await fireEvent.press(screen.getByTestId('gym-view'))
    await wait(1000)
    await tap('How to, Overhead Press')
    await wait(1000)
    // Nothing of the list is left in sight or in reach under it.
    expect(StyleSheet.flatten(screen.getByTestId('gym-list-page', { includeHiddenElements: true }).props.style)).toMatchObject({ opacity: 0 })
    expect(screen.queryByTestId('gym-list-page')).toBeNull()
    expect(screen.getByTestId('gym-how-to')).toBeTruthy()
    await tap('Close')
    await wait(1000)
    expect(screen.queryByTestId('gym-how-to')).toBeNull()
    expect(screen.getByTestId('gym-list-page')).toBeTruthy()
    // The view is kept as a setting.
    await fireEvent.press(screen.getByTestId('gym-view'))
    await wait(1000)
  })

  it('goes away as the set is logged, and the rest starts', async () => {
    await two()
    await tap('How to')
    await press()
    expect(screen.queryByTestId('how-to-view')).toBeNull()
    expect(set().completed).toBe(true)
    expect(store().restEndsAt).not.toBeNull()
  })

  it('looks at another lift without moving the workout', async () => {
    await two()
    await tap('How to')
    await turn('next')
    expect(screen.getByLabelText(/^Exercises, 2 of 2, Overhead Press/)).toBeTruthy()
    expect(store().gymExIdx).toBe(0)
    expect(says()).toBe('Set 1 done, 185 lb × 8')
    await tap('Close')
    expect(screen.getByLabelText(/^Exercises, 1 of 2, Bench Press/)).toBeTruthy()
  })

  it('shows the next lift after the last set of one', async () => {
    await open(exercise(1, 'Bench Press', sets(1, { completed: true })), exercise(2, 'Overhead Press', sets(3)))
    await tap('How to')
    expect(screen.getByLabelText(/^Exercises, 2 of 2, Overhead Press, next/)).toBeTruthy()
  })
})

describe('a lift never done', () => {
  const line = () => screen.queryByTestId('gym-first-time')

  it('says so for the first set only, and opens How to', async () => {
    useLastSets.setState({ known: true })
    await two()
    expect(line()).toBeTruthy()
    await fireEvent.press(line()!)
    expect(screen.getByTestId('how-to-view')).toBeTruthy()
    await tap('Close')
    await press()
    expect(line()).toBeNull()
  })

  it('says nothing when the phone cannot tell, or the lift has a last time', async () => {
    const view = await two()
    expect(line()).toBeNull()
    await view.unmount()
    useLastSets.setState({ known: true, last: { 1: { exercise_id: 1, started_at: '2026-03-01T10:00:00Z', sets: [{ reps: 8, weight: 180, duration: 0, distance: 0 }] } } })
    await two()
    expect(line()).toBeNull()
  })
})

describe('the rest line', () => {
  it('opens the number and the usual lengths', async () => {
    await two()
    await fireEvent.press(screen.getByTestId('gym-rest-line'))
    await fireEvent.press(screen.getByText('1:30'))
    expect(store().session!.exercises[0].rest_seconds).toBe(90)
  })

  it('in a superset shows the rest the round will start, and none mid-round', async () => {
    await open(
      exercise(1, 'Bench Press', sets(2), { superset_group: 1, rest_seconds: 60 }),
      exercise(2, 'Row', sets(2), { superset_group: 1, rest_seconds: 150 }),
    )
    expect(screen.queryByText(/^Rest \d/)).toBeNull()
    await press()
    await wait(1000)
    expect(screen.getByText('Rest 2:30')).toBeTruthy()
  })
})

describe('steps from what is shown', () => {
  it('a hold’s grey target', async () => {
    await open(exercise(1, 'Plank', blank({ target_duration: 45 }), {}, 'time'))
    await tap('Increase time')
    expect(set().duration).toBe(50)
  })

  it('a run’s grey distance, bringing the time with it', async () => {
    await open(exercise(1, 'Run', blank({ target_duration: 1500, target_distance: 5000 }), {}, 'distance_time'))
    await tap('Increase distance')
    expect(set().distance).toBeGreaterThan(5000)
    expect(set().duration).toBe(1500)
  })

  it('a cleared weight’s target', async () => {
    await open(exercise(1, 'Bench Press', sets(2, { actual_weight: 0 })))
    await tap('Increase weight')
    expect(Math.round(set().actual_weight)).toBe(190)
  })

  it('and says the number on the grip', async () => {
    await two()
    expect(screen.getByLabelText('Increase weight').props.accessibilityValue).toEqual({ text: '185 lb' })
  })
})

describe('the main button', () => {
  it('starts a weighted hold on the second press when no weight is given', async () => {
    await open(exercise(1, 'Carry', blank(), {}, 'time_weight'))
    expect(says()).toBe('Enter the weight')
    await press()
    expect(says()).toBe('Next, time')
    await press()
    await wait(1000)
    expect(says()).toBe('Start the hold')
    await press()
    expect(set().timer_started_at).toEqual(expect.any(Number))
    expect(set().completed).toBe(false)
  })

  it('takes a double tap on "Enter the weight" for one', async () => {
    await open(exercise(1, 'Bench Press', blank({ actual_reps: 8, target_reps: 8 })))
    await press()
    await press()
    expect(set().completed).toBe(false)
    await wait(1000)
    await press()
    expect(set().completed).toBe(true)
  })

  it('logs no set of no reps', async () => {
    await open(exercise(1, 'Pull Up', blank(), {}, 'reps'))
    expect(says()).toBe('Enter the reps')
    await press()
    await wait(1000)
    await press()
    expect(set().completed).toBe(false)
  })

  it('does not offer a skipped warm-up as the next set', async () => {
    await open(exercise(1, 'Bench Press', [...sets(1, { is_warmup: true }), ...sets(1, { completed: true })]), exercise(2, 'Row', sets(1)))
    await turn('next')
    await turn('previous')
    expect(says()).toBe('Next: Row')
  })

  it('says it stops a run’s watch, not that it ends the run', async () => {
    await open(exercise(1, 'Run', blank(), {}, 'distance_time'))
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    await wait(5000)
    expect(main()).toHaveTextContent('Stop, 0:05')
  })

  it('lets a hold stopped by mistake go on', async () => {
    await open(exercise(1, 'Carry', sets(1, { duration: 20 }), {}, 'time_weight'))
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    expect(set().timer_started_at).toEqual(expect.any(Number))
  })
})

describe('a done set', () => {
  it('comes back with Undo after Remove', async () => {
    await two()
    await press()
    await log()
    await fireEvent.press(screen.getByTestId('gym-plate-slot-0-0'))
    await tap('Remove')
    expect(store().session!.exercises[0].sets).toHaveLength(2)
    await tap('Undo')
    expect(store().session!.exercises[0].sets.map((s) => s.completed)).toEqual([true, true, false])
  })

  it('is no longer being changed after a visit to another exercise', async () => {
    await two()
    await press()
    await fireEvent.press(screen.getByTestId('gym-plate-slot-0-0'))
    expect(says()).toBe('Back to set 2')
    // As the exercises sheet and a reorder move: straight through the store.
    await act(async () => { store().setGymState('exercise', 1, 0) })
    await act(async () => { store().setGymState('exercise', 0, 1) })
    expect(says()).toMatch(/^Start set 2/)
  })

  it('is announced, with the rest it starts', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {})
    await two()
    await press()
    expect(announce).toHaveBeenLastCalledWith('Set 1 logged: 185 lb × 8. Rest 2m')
    announce.mockRestore()
  })
})

describe('the note', () => {
  it('is kept when its sheet is left by the backdrop', async () => {
    await open(exercise(1, 'Bench Press', sets(1), { notes: 'old' }))
    await fireEvent.press(screen.getByLabelText(/^Note: old/))
    await fireEvent.changeText(screen.getByDisplayValue('old'), 'elbows in')
    // Android's back and the backdrop both come through the sheet's own close.
    type Node = { props: Record<string, unknown>; parent: Node | null }
    let node = screen.getByTestId('sheet-grabber') as unknown as Node | null
    while (node && !node.props.onRequestClose) node = node.parent
    await act(async () => { (node!.props.onRequestClose as () => void)() })
    expect(store().session!.exercises[0].notes).toBe('elbows in')
  })
})

describe('the set strip', () => {
  it('stands the sets still to come as rings, the current one as an empty oval', async () => {
    await two()
    await press()
    expect(screen.getAllByTestId('gym-set-planned', { includeHiddenElements: true })).toHaveLength(1)
    // The bar comes out of the one plate on it.
    expect(screen.getAllByTestId('gym-set-through', { includeHiddenElements: true })).toHaveLength(1)
    expect(screen.getAllByTestId('gym-set-ring', { includeHiddenElements: true })).toHaveLength(1)
  })
})
