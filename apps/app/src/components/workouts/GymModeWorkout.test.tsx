import { AccessibilityInfo } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, restLabel, type ActiveSession } from '@lyftr/shared'
import { useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { GymModeWorkout, firstOpenExercise } from './GymModeWorkout'
import { SHEET_CLOSE_MAX_MS } from '../ui/Sheet'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
  usePathname: () => '/workouts/active',
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const session = (): ActiveSession => ({
  name: 'Workout', started_at: new Date().toISOString(), tz_offset_minutes: 0,
  exercises: [{
    exercise_id: 1,
    exercise: { id: 1, name: 'Bench Press', muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '' },
    notes: '', rest_seconds: 90,
    sets: [1, 2, 3].map((set_number) => ({
      set_number, target_reps: 8, target_weight: 100, actual_reps: 8, actual_weight: 100,
      completed: set_number === 1,
    })),
  }],
})

beforeEach(async () => {
  jest.useFakeTimers()
  await i18n.changeLanguage('en')
  // Loaded, so the unit is the account's own and the fields take numbers.
  useSettingsStore.setState(({ settings }) => ({ loaded: true, settings: { ...settings, rest_enabled: true } }))
  useWorkoutSession.setState({ session: session(), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 1 })
  useWorkoutSession.getState().startRest(90, 0, 0)
})

afterEach(() => {
  useWorkoutSession.getState().cancelSession()
  jest.useRealTimers()
})

it.each([false, true])('can complete the next set during rest (paused: %s)', async (paused) => {
  if (paused) useWorkoutSession.getState().pauseRest()
  const view = await render(<GymModeWorkout />)
  await act(async () => { jest.advanceTimersByTime(15_000) })

  await fireEvent.press(screen.getByText('Complete set'))

  const state = useWorkoutSession.getState()
  expect(state.session!.exercises[0].sets.map((set) => set.completed)).toEqual([true, true, false])
  expect(state.gymSetIdx).toBe(2)
  expect(state.restSetIdx).toBe(1)
  expect(state.restEndsAt).toBe(Date.now() + 90_000)
  expect(state.restPausedRemainingMs).toBeNull()
  expect(screen.getByText('Complete set')).toBeTruthy()

  // Undoing the set that owns the new timer still clears that timer.
  await act(async () => { state.setGymState('exercise', 0, 1) })
  await fireEvent.press(screen.getByText('Completed'))
  expect(useWorkoutSession.getState().restEndsAt).toBeNull()
  expect(useWorkoutSession.getState().session!.exercises[0].sets[1].completed).toBe(false)
  await view.unmount()
})

it('steps the weight by what the exercise is done with, and the sets still to come follow', async () => {
  const view = await render(<GymModeWorkout />)
  await fireEvent.press(screen.getByLabelText('Increase weight'))
  // A barbell in pounds: 5. Set 1 is done and stays.
  expect(useWorkoutSession.getState().session!.exercises[0].sets.map((s) => s.actual_weight)).toEqual([100, 105, 105])
  await view.unmount()
})

describe('top bar', () => {
  const second = () => ({
    ...session().exercises[0], exercise_id: 2,
    exercise: { ...session().exercises[0].exercise, id: 2, name: 'Squat' },
  })
  beforeEach(() => {
    useWorkoutSession.getState().clearRest()
    const s = session()
    useWorkoutSession.setState({ session: { ...s, exercises: [...s.exercises, second()] }, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 1 })
  })

  it('opens the exercises sheet from the exercise heading and jumps to the first set still to do', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercises, 1 of 2, Bench Press, chest, 1/3 sets done' }))
    await fireEvent.press(screen.getByLabelText('2. Squat, 1/3 sets done'))
    const state = useWorkoutSession.getState()
    // Squat's set 1 is logged, so it opens on set 2.
    expect([state.gymPhase, state.gymExIdx, state.gymSetIdx]).toEqual(['exercise-info', 1, 1])
    expect(screen.queryByLabelText(/^1\. Bench Press/)).toBeNull()
    // The info phase's title is the same switcher, so the way back is the sheet.
    expect(screen.getByRole('button', { name: 'Exercises, 2 of 2, Squat, chest, Barbell, strength' })).toBeTruthy()
    await view.unmount()
  })

  it('names the exercise once, with its position under it', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.getAllByText('Bench Press')).toHaveLength(1)
    expect(screen.getByText('1/2')).toBeTruthy()
    expect(screen.getByText('1/3 sets done')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    await view.unmount()
  })

  it('reorders from the exercise screen, and the screen stays on the same exercise', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercises, 1 of 2, Bench Press, chest, 1/3 sets done' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Reorder exercises' }))
    await fireEvent.press(screen.getByLabelText('Move Bench Press down'))
    const state = useWorkoutSession.getState()
    expect(state.session!.exercises.map((e) => e.exercise.name)).toEqual(['Squat', 'Bench Press'])
    expect(state.gymExIdx).toBe(1)
    await view.unmount()
  })

  it('minimizes from the ⌄ button, not from the menu', async () => {
    useWorkoutSession.setState({ gymOpen: true })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    expect(screen.queryByText('Minimize')).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Minimize' }))
    expect(useWorkoutSession.getState().gymOpen).toBe(false)
    await view.unmount()
  })

  it('lists the workout actions in the menu; Discard is last and still asks first', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.queryByRole('button', { name: 'Discard workout' })).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    const labels = ['Add exercise', 'Reorder exercises', 'All exercises', 'Workout overview', 'Discard workout']
    for (const l of labels) expect(screen.getByText(l)).toBeTruthy()
    expect(screen.getByText('Workout · 2/6 sets')).toBeTruthy()
    await fireEvent.press(screen.getByText('Discard workout'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByText('Discard workout?')).toBeTruthy()
    expect(useWorkoutSession.getState().session).not.toBeNull()
    await view.unmount()
  })

  it.each([
    ['Reorder exercises', 'Move Bench Press down'],
    ['All exercises', '2. Squat, 1/3 sets done'],
  ])('the menu item %s opens the exercises sheet on its view', async (item, inSheet) => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText(item))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByLabelText(inSheet)).toBeTruthy()
    await view.unmount()
  })

  it('reaches the overview from the menu', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Workout overview'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(useWorkoutSession.getState().gymPhase).toBe('overview')
    // Sets are logged, so it continues where the workout is rather than restarting at 1.
    await fireEvent.press(screen.getByText('Continue workout'))
    const state = useWorkoutSession.getState()
    expect([state.gymPhase, state.gymExIdx, state.gymSetIdx]).toEqual(['exercise-info', 0, 1])
    await view.unmount()
  })

  it('tapping the exercise being worked only closes the sheet', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercises, 1 of 2, Bench Press, chest, 1/3 sets done' }))
    await fireEvent.press(screen.getByLabelText('1. Bench Press, current exercise, 1/3 sets done'))
    const state = useWorkoutSession.getState()
    expect([state.gymPhase, state.gymExIdx, state.gymSetIdx]).toEqual(['exercise', 0, 1])
    await view.unmount()
  })

  it('asks before removing an exercise that has logged sets', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Remove this exercise'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(useWorkoutSession.getState().session!.exercises).toHaveLength(2)
    expect(screen.getByText('Bench Press and its 1 completed set will be removed from this workout.')).toBeTruthy()
    await fireEvent.press(screen.getByText('Remove'))
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.exercise.name)).toEqual(['Squat'])
    await view.unmount()
  })

  it('removes an exercise with nothing logged at once', async () => {
    const s = useWorkoutSession.getState().session!
    useWorkoutSession.setState({
      session: { ...s, exercises: s.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: false })) })) },
    })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Remove this exercise'))
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.exercise.name)).toEqual(['Squat'])
    await view.unmount()
  })

  it('offers Remove set in the options sheet only on a set not yet logged', async () => {
    useWorkoutSession.setState({ gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText(/options, Bench Press/))
    expect(screen.getByText('RPE')).toBeTruthy()
    expect(screen.queryByText('Remove set')).toBeNull()
    await view.unmount()
    useWorkoutSession.setState({ gymSetIdx: 1 })
    await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText(/options, Bench Press/))
    expect(screen.getByText('Remove set')).toBeTruthy()
  })

  it('marks a warm-up as W in the set chips and echoes the state on the options button', async () => {
    useWorkoutSession.getState().setWarmup(0, 0, true)
    useWorkoutSession.getState().setRpe(0, 0, 8)
    useWorkoutSession.setState({ gymSetIdx: 0 })
    await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Warm-up 1, done')).toBeTruthy()
    expect(screen.getByText('Warm-up set · RPE 8')).toBeTruthy()
  })

  it('draws one progress segment per exercise', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.getByTestId('gym-progress-seg-0', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByTestId('gym-progress-seg-1', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.queryByTestId('gym-progress-seg-2', { includeHiddenElements: true })).toBeNull()
    await view.unmount()
  })

  it('ticks the elapsed clock from the session start', async () => {
    const s = useWorkoutSession.getState().session!
    useWorkoutSession.setState({ session: { ...s, started_at: new Date(Date.now() - 90_000).toISOString() } })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Workout time 01:30')).toBeTruthy()
    expect(screen.getByText('2/6 sets')).toBeTruthy()
    await act(async () => { jest.advanceTimersByTime(1_000) })
    expect(screen.getByText('01:31')).toBeTruthy()
    await view.unmount()
  })
})

describe('Finish sheet', () => {
  const setCompleted = (done: boolean[]) => {
    const s = session()
    useWorkoutSession.setState({
      session: { ...s, exercises: [{ ...s.exercises[0], sets: s.exercises[0].sets.map((st, i) => ({ ...st, completed: done[i] })) }] },
    })
  }
  const openFinish = async () => {
    useWorkoutSession.getState().clearRest()
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByText('Finish workout'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    return view
  }

  it('says unfinished sets will not be saved', async () => {
    const view = await openFinish()
    expect(screen.getByText("1 of 3 sets completed. 2 unfinished sets won't be saved.")).toBeTruthy()
    await view.unmount()
  })

  it('keeps the plain message when every set is done', async () => {
    setCompleted([true, true, true])
    const view = await openFinish()
    expect(screen.getByText('3 of 3 sets completed. Workout will be saved.')).toBeTruthy()
    await view.unmount()
  })

  it('offers Discard, not an empty save, when nothing is completed', async () => {
    setCompleted([false, false, false])
    const view = await openFinish()
    expect(screen.getByText('Nothing to save yet')).toBeTruthy()
    await fireEvent.press(screen.getByText('Discard'))
    expect(useWorkoutSession.getState().session).toBeNull()
    expect(useWorkoutOutcome.getState().outcome?.kind).toBe('discarded')
    await view.unmount()
  })
})

describe('supersets', () => {
  const grouped = (): ActiveSession => {
    const base = session().exercises[0]
    const mk = (id: number, name: string, rest: number) => ({
      ...base, exercise_id: id, exercise: { ...base.exercise, id, name }, rest_seconds: rest, superset_group: 1,
      sets: [1, 2].map((set_number) => ({ ...base.sets[0], set_number, completed: false })),
    })
    return { ...session(), exercises: [mk(1, 'Bench Press', 30), mk(2, 'Row', 75)] }
  }
  beforeEach(() => {
    useWorkoutSession.getState().clearRest()
    useWorkoutSession.setState({ session: grouped(), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  })

  it('advances A1 -> B1 -> A2, announces each jump and rests only after the round', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {})
    const view = await render(<GymModeWorkout />)
    const pos = () => { const s = useWorkoutSession.getState(); return [s.gymPhase, s.gymExIdx, s.gymSetIdx, s.restEndsAt != null] }

    await fireEvent.press(screen.getByText('Complete set'))
    expect(pos()).toEqual(['exercise', 1, 0, false])
    expect(announce).toHaveBeenLastCalledWith('Next: Row, set 1')

    await fireEvent.press(screen.getByText('Complete set'))
    expect(pos()).toEqual(['exercise', 0, 1, true])
    expect(useWorkoutSession.getState().restDurationSec).toBe(75)
    expect(announce).toHaveBeenLastCalledWith('Next: Bench Press, set 2')
    announce.mockRestore()
    await view.unmount()
  })

  it('shows the round pill and the Then card, and offers Remove from superset in the menu', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.getByText('1/2')).toBeTruthy()
    expect(screen.getByText('Superset A · Round 1 of 2')).toBeTruthy()
    expect(screen.getByLabelText('Straight to Row · set 1, no rest')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Remove from superset A'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.superset_group ?? null)).toEqual([null, null])
    await view.unmount()
  })

  it('names the rest in the Then card on the last step of a round', async () => {
    useWorkoutSession.getState().completeSet(0, 0)
    useWorkoutSession.setState({ gymExIdx: 1, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText(`Rest ${restLabel(75)}, then Bench Press · set 2`)).toBeTruthy()
    await view.unmount()
  })

  it('shows a toast when a set hands over to the partner', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByText('Complete set'))
    const hidden = { includeHiddenElements: true }
    expect(screen.getByTestId('gym-superset-toast', hidden)).toBeTruthy()
    expect(screen.getByText('Next: Row, set 1', hidden)).toBeTruthy()
    await act(async () => { jest.advanceTimersByTime(3000) })
    expect(screen.queryByTestId('gym-superset-toast', hidden)).toBeNull()
    await view.unmount()
  })

  it('swaps the set body for the round recap and Up next while the round rest runs', async () => {
    const st = useWorkoutSession.getState()
    st.completeSet(0, 0)
    st.completeSet(1, 0)
    useWorkoutSession.setState({ gymExIdx: 0, gymSetIdx: 1 })
    st.startRest(75, 1, 0)
    const view = await render(<GymModeWorkout />)
    expect(screen.getByTestId('gym-round-complete')).toBeTruthy()
    expect(screen.getByText('This round')).toBeTruthy()
    expect(screen.getByText('Round 1 of 2 done')).toBeTruthy()
    expect(screen.getByText('Bench Press · set 2')).toBeTruthy()
    expect(screen.getByText('Up next · final round')).toBeTruthy()
    expect(screen.getByText('100 lb × 8, then straight to Row')).toBeTruthy()
    expect(screen.queryByText('Complete set')).toBeNull()
    await view.unmount()
  })

  it('pairs from the menu sheet, moving the partner next to this exercise', async () => {
    const s = grouped()
    const third = { ...s.exercises[0], exercise_id: 3, exercise: { ...s.exercises[0].exercise, id: 3, name: 'Squat' } }
    useWorkoutSession.setState({
      session: { ...s, exercises: [{ ...s.exercises[0], superset_group: null }, { ...third, superset_group: null }, { ...s.exercises[1], superset_group: null }] },
    })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Superset with…'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    await fireEvent.press(screen.getByRole('radio', { name: /Row/ }))
    await fireEvent.press(screen.getByText('Create superset'))
    const rows = useWorkoutSession.getState().session!.exercises
    expect(rows.map((e) => e.exercise.name)).toEqual(['Bench Press', 'Row', 'Squat'])
    expect(rows.map((e) => e.superset_group ?? null)).toEqual([1, 1, null])
    expect(useWorkoutSession.getState().gymExIdx).toBe(0)
    await view.unmount()
  })

  it('picking a member from the sheet lands on the group\'s first open step', async () => {
    const s = grouped()
    useWorkoutSession.getState().completeSet(0, 0)
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: /^Exercises, 1 of 2, Bench Press/ }))
    await fireEvent.press(screen.getByLabelText(/^2\. Row/))
    const st = useWorkoutSession.getState()
    expect([st.gymPhase, st.gymExIdx, st.gymSetIdx]).toEqual(['exercise-info', 1, 0])
    expect(s.exercises).toHaveLength(2)
    await view.unmount()
  })
})

describe('exercise info instructions', () => {
  const showInfo = (exercise: Partial<ActiveSession['exercises'][0]['exercise']>) => {
    const s = session()
    s.exercises[0].exercise = { ...s.exercises[0].exercise, ...exercise }
    useWorkoutSession.getState().clearRest()
    useWorkoutSession.setState({ session: s, gymPhase: 'exercise-info', gymExIdx: 0, gymSetIdx: 0 })
  }

  it('numbers the server\'s list rather than the description', async () => {
    showInfo({ description: '1. Old', instructions: ['Unrack', 'Lower to chest'] })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByText(/Lower to chest/)).toBeTruthy()
    expect(screen.getByText('2.')).toBeTruthy()
    expect(screen.queryByText(/Old/)).toBeNull()
    await view.unmount()
  })

  it('reads the description when the server sent no list', async () => {
    showInfo({ description: '1. Unrack\n2. Drive up' })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByText(/Drive up/)).toBeTruthy()
    await view.unmount()
  })
})

describe('tracking types in gym mode', () => {
  const typed = (tracking_type: string, set: object = {}): ActiveSession => {
    const s = session()
    return {
      ...s,
      exercises: [{
        ...s.exercises[0],
        exercise: { ...s.exercises[0].exercise, tracking_type } as never,
        sets: [{ set_number: 1, target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0, completed: false, ...set }],
      }],
    }
  }
  beforeEach(() => {
    useWorkoutSession.getState().clearRest()
  })

  it('GymModeWorkout shows time and distance tiles for a run', async () => {
    useWorkoutSession.setState({ session: typed('distance_time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Time')).toBeTruthy()
    expect(screen.getByLabelText('Distance')).toBeTruthy()
    expect(screen.queryByLabelText('Reps')).toBeNull()
    expect(screen.queryByLabelText('Weight')).toBeNull()
    expect(screen.getByText('Start timer')).toBeTruthy()
    await view.unmount()
  })

  it('GymModeWorkout timer: stop writes elapsed seconds', async () => {
    useWorkoutSession.setState({ session: typed('time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByText('Start timer'))
    expect(useWorkoutSession.getState().session!.exercises[0].sets[0].timer_started_at).toEqual(expect.any(Number))
    await act(async () => { jest.advanceTimersByTime(65_000) })
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('1:05')
    expect(screen.getByText('Stop timer')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    expect(screen.queryByTestId('gym-running-clock')).toBeNull()
    expect(screen.getByText('Start timer')).toBeTruthy()
    const set = useWorkoutSession.getState().session!.exercises[0].sets[0]
    expect(set.duration).toBe(65)
    expect(set.timer_started_at).toBeUndefined()
    expect(screen.getByLabelText('Time').props.value).toBe('1:05')
    await view.unmount()
  })

  it('GymModeWorkout timer: start and stop are announced, and a second run adds to the first', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {})
    useWorkoutSession.setState({ session: typed('time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    expect(announce).toHaveBeenLastCalledWith('Timer started')
    await act(async () => { jest.advanceTimersByTime(20_000) })
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    expect(announce).toHaveBeenLastCalledWith('Timer stopped at 0:20')
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    await act(async () => { jest.advanceTimersByTime(10_000) })
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('0:30')
    await fireEvent.press(screen.getByTestId('gym-set-timer'))
    expect(useWorkoutSession.getState().session!.exercises[0].sets[0].duration).toBe(30)
    announce.mockRestore()
    await view.unmount()
  })

  it('GymModeWorkout labels the previous and next set buttons on every platform', async () => {
    useWorkoutSession.setState({ session: typed('time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Previous set')).toBeTruthy()
    expect(screen.getByLabelText('Next set')).toBeTruthy()
    await view.unmount()
  })
})

describe('opening the gym screen', () => {
  const three = (): ActiveSession => {
    const base = session().exercises[0]
    const ex = (id: number, completed: boolean) => ({ ...base, exercise_id: id, exercise: { ...base.exercise, id, name: `Move ${id}` }, sets: base.sets.map((s) => ({ ...s, completed })) })
    return { ...session(), exercises: [ex(1, true), ex(2, false), ex(3, false)] }
  }

  it('firstOpenExercise: the first exercise with a set to do, else the first', () => {
    expect(firstOpenExercise(three().exercises)).toBe(1)
    expect(firstOpenExercise(three().exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, completed: true })) })))).toBe(0)
    expect(firstOpenExercise([])).toBe(0)
  })

  it('Continue workout opens the first exercise still to do, not the last one added', async () => {
    useWorkoutSession.getState().clearRest()
    useWorkoutSession.setState({ session: three(), gymPhase: 'overview', gymExIdx: 2, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByText('Continue workout'))
    expect(useWorkoutSession.getState()).toMatchObject({ gymPhase: 'exercise-info', gymExIdx: 1, gymSetIdx: 0 })
    await view.unmount()
  })
})
