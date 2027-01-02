import { AccessibilityInfo, Platform, TextInput } from 'react-native'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'
import { i18n, restLabel, type ActiveSession } from '@lyftr/shared'
import { useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import * as finishModule from '../../lib/finishWorkout'
import { GymModeWorkout } from './GymModeWorkout'
import { SHEET_ANIM_MS, SHEET_CLOSE_MAX_MS } from '../ui/Sheet'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  usePathname: () => '/workouts/active',
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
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

  // Started first, so a stray tap in the rest logs nothing.
  await fireEvent.press(screen.getByText('Start set 2'))
  expect(useWorkoutSession.getState().session!.exercises[0].sets[1].completed).toBe(false)
  await act(async () => { jest.advanceTimersByTime(1000) })
  await fireEvent.press(screen.getByText('Set 2 done'))

  const state = useWorkoutSession.getState()
  expect(state.session!.exercises[0].sets.map((set) => set.completed)).toEqual([true, true, false])
  expect(state.gymSetIdx).toBe(2)
  expect(state.restSetIdx).toBe(1)
  expect(state.restEndsAt).toBe(Date.now() + 90_000)
  expect(state.restPausedRemainingMs).toBeNull()
  expect(screen.getByText('Start set 3')).toBeTruthy()

  // Undoing the set that owns the new timer still clears that timer: a tap on its plate, then Not done.
  await fireEvent.press(screen.getByLabelText('Set 2, done, resting'))
  await fireEvent.press(screen.getByLabelText('Not done'))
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
    // Straight to its plate.
    expect([state.gymPhase, state.gymExIdx, state.gymSetIdx]).toEqual(['exercise', 1, 1])
    await waitFor(() => expect(screen.queryByLabelText(/^1\. Bench Press/)).toBeNull())
    expect(screen.getByRole('button', { name: 'Exercises, 2 of 2, Squat, chest, 1/3 sets done' })).toBeTruthy()
    await view.unmount()
  })

  it('names the exercise once', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.getAllByText('Bench Press')).toHaveLength(1)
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
    // Back to where one came from; only an address opened by itself has nothing to go back to.
    expect(router.back).toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
    await view.unmount()
  })

  it('goes to the workouts list when there is nothing to go back to', async () => {
    jest.mocked(router.canGoBack).mockReturnValueOnce(false)
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'Minimize' }))
    expect(router.replace).toHaveBeenCalledWith('/workouts')
    await view.unmount()
  })

  it('lists the workout actions in the menu; Discard is last and still asks first', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.queryByRole('button', { name: 'Discard workout' })).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    // The set's rows, the exercise's, then the workout's; what is on the screen already is not said again.
    const labels = ['Make this set a warm-up', 'Effort (RPE)', 'Remove set', 'Swap exercise', 'Note', 'Rest length', 'Superset with…', 'Remove this exercise', 'Add exercise', 'Reorder exercises', 'Discard workout']
    for (const l of labels) expect(screen.getByText(l)).toBeTruthy()
    for (const l of ['All exercises', 'Add set', 'Set options']) expect(screen.queryByText(l)).toBeNull()
    expect(screen.getAllByTestId('action-group')).toHaveLength(3)
    expect(screen.getByText('Workout · 2/6 sets')).toBeTruthy()
    await fireEvent.press(screen.getByText('Discard workout'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByText('Discard the workout?')).toBeTruthy()
    expect(useWorkoutSession.getState().session).not.toBeNull()
    await view.unmount()
  })

  it('the menu item Reorder exercises opens the exercises sheet on that view', async () => {
    const [item, inSheet] = ['Reorder exercises', 'Move Bench Press down']
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText(item))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByLabelText(inSheet)).toBeTruthy()
    await view.unmount()
  })

  it('adds an exercise from the sheet under the name, once the sheet has gone', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercises, 1 of 2, Bench Press, chest, 1/3 sets done' }))
    await fireEvent.press(screen.getByText('Add exercise'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByLabelText('Search exercises…')).toBeTruthy()
    await view.unmount()
  })

  it('switches between the plate and the list from the button beside the main button, keeping the main button and Undo', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Show as a list'))
    expect(useSettingsStore.getState().settings.workout_layout).toBe('list')
    expect(screen.getByTestId('gym-set-list')).toBeTruthy()
    expect(screen.queryByTestId('gym-set-plate')).toBeNull()
    expect(screen.getByTestId('gym-main-button')).toHaveTextContent('Set 2 done')
    // With no rest running the list takes the line's place; the open set's rest is in its menu.
    expect(screen.queryByTestId('gym-rest-strip')).toBeNull()
    await act(async () => { useWorkoutSession.getState().startRest(90, 0, 0) })
    expect(screen.getByTestId('gym-rest-strip')).toBeTruthy()
    await act(async () => { useWorkoutSession.getState().clearRest() })
    expect(screen.getByTestId('gym-undo')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Show one set at a time'))
    expect(screen.getByTestId('gym-set-plate')).toBeTruthy()
    await view.unmount()
  })

  it('leaves How to when the list is asked for, so nothing lies over it', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('How to'))
    await fireEvent.press(screen.getByLabelText('Show as a list'))
    expect(useWorkoutSession.getState().gymPhase).toBe('exercise')
    expect(screen.queryByTestId('gym-how-to')).toBeNull()
    await view.unmount()
    await act(async () => { await useSettingsStore.getState().setWorkoutLayout('gym') })
  })

  it('tapping the exercise being worked only closes the sheet', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'Exercises, 1 of 2, Bench Press, chest, 1/3 sets done' }))
    await fireEvent.press(screen.getByLabelText('1. Bench Press, current exercise, 1/3 sets done'))
    const state = useWorkoutSession.getState()
    expect([state.gymPhase, state.gymExIdx, state.gymSetIdx]).toEqual(['exercise', 0, 1])
    await view.unmount()
  })

  it('removes an exercise at once, and Undo puts it back where it stood with its sets', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Remove this exercise'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.exercise.name)).toEqual(['Squat'])
    expect(screen.getByText('Bench Press removed')).toBeTruthy()
    await fireEvent.press(screen.getAllByText('Undo').at(-1)!)
    const state = useWorkoutSession.getState()
    expect(state.session!.exercises.map((e) => e.exercise.name)).toEqual(['Bench Press', 'Squat'])
    expect(state.session!.exercises[0].sets.map((st) => st.completed)).toEqual([true, false, false])
    expect(state.gymExIdx).toBe(0)
    await view.unmount()
  })

  it('keeps Add set on the bar, not in the menu', async () => {
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByTestId('gym-add-set'))
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.sets.length)).toEqual([4, 3])
    await view.unmount()
  })

  it('keeps a way to add a set on the bar of an exercise just finished', async () => {
    useWorkoutSession.getState().completeSet(0, 1)
    useWorkoutSession.setState({ gymSetIdx: 2 })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByText('Set 3 done'))
    expect(screen.getByTestId('gym-bar-closed')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('gym-add-set'))
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.sets.length)).toEqual([4, 3])
    await view.unmount()
  })

  it('asks for the rest timer to be on where a length is chosen while it is off', async () => {
    const setRestEnabled = jest.fn(async (on: boolean) => { useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, rest_enabled: on } })) })
    useSettingsStore.setState(({ settings }) => ({ setRestEnabled, settings: { ...settings, rest_enabled: false } }))
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Rest length'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByText('Rest timer is off')).toBeTruthy()
    await fireEvent(screen.getByLabelText('Rest timer'), 'valueChange', true)
    expect(setRestEnabled).toHaveBeenCalledWith(true)
    expect(screen.queryByTestId('gym-rest-off')).toBeNull()
    await view.unmount()
  })

  it('opens the note with its field focused, once the sheet has arrived', async () => {
    const focus = jest.spyOn(TextInput.prototype, 'focus')
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Note'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    focus.mockClear()
    await act(async () => { jest.advanceTimersByTime(SHEET_ANIM_MS) })
    expect(screen.getByLabelText('Note')).toBeTruthy()
    expect(focus).toHaveBeenCalled()
    focus.mockRestore()
    await view.unmount()
  })

  it('removes an exercise with nothing logged at once', async () => {
    const s = useWorkoutSession.getState().session!
    useWorkoutSession.setState({
      session: { ...s, exercises: s.exercises.map((e) => ({ ...e, sets: e.sets.map((st) => ({ ...st, completed: false })) })) },
    })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Remove this exercise'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.exercise.name)).toEqual(['Squat'])
    await view.unmount()
  })

  it('holds the open set\'s warm-up, RPE and removal in the one menu', async () => {
    const view = await render(<GymModeWorkout />)
    const names = () => useWorkoutSession.getState().session!.exercises[0].sets.length
    expect(screen.queryByLabelText('Options, Set 2, Bench Press')).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    expect(screen.getByText('Make this set a warm-up')).toBeTruthy()
    expect(screen.getByText('Remove set')).toBeTruthy()
    await fireEvent.press(screen.getByText('Effort (RPE)'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByRole('switch', { name: 'Warm-up set' })).toBeTruthy()
    const before = names()
    await fireEvent.press(screen.getByText('Remove set'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(names()).toBe(before - 1)
    await view.unmount()
  })

  it('names a warm-up under the bar, on a pale plate, with its own words on the button', async () => {
    useWorkoutSession.getState().setWarmup(0, 1, true)
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Warm-up 1')).toBeTruthy()
    expect(screen.getByTestId('gym-set-of')).toHaveTextContent('Warm-up 1')
    expect(screen.getByTestId('gym-plate-pale')).toBeTruthy()
    expect(screen.getByText('Warm-up done')).toBeTruthy()
    await view.unmount()
  })

  it('ticks the elapsed clock from the session start', async () => {
    const s = useWorkoutSession.getState().session!
    useWorkoutSession.setState({ session: { ...s, started_at: new Date(Date.now() - 90_000).toISOString() } })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Workout time 01:30')).toBeTruthy()
    // The set count is in the menu's heading, not on the screen.
    expect(screen.queryByText('2/6 sets')).toBeNull()
    await act(async () => { jest.advanceTimersByTime(1_000) })
    expect(screen.getByText('01:31')).toBeTruthy()
    await view.unmount()
  })
})

describe('a workout left open', () => {
  const MINUTE = 60_000
  afterEach(() => { jest.restoreAllMocks() })
  // Started yesterday evening, last set ticked 52 minutes in, finished now.
  const stale = (done: boolean) => {
    useWorkoutSession.getState().clearRest()
    const s = session()
    const start = Date.now() - 19 * 60 * MINUTE
    const last = start + 50.5 * MINUTE
    useWorkoutSession.setState({ session: { ...s, started_at: new Date(start).toISOString(), exercises: [{ ...s.exercises[0], sets: s.exercises[0].sets.map((set) => ({ ...set, completed: done || set.set_number === 1, ...((done || set.set_number === 1) && { done_at: last }) })) }] } })
    return last + 90_000
  }
  const finish = async () => {
    const spy = jest.spyOn(finishModule, 'finishWorkout').mockResolvedValue('saved')
    await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Finish'))
    return spy
  }

  it('offers the end of the last set and its rest, and saves that', async () => {
    const end = stale(false)
    const spy = await finish()
    expect(screen.getByText(/^You were done at .*, 52 min\.$/)).toBeTruthy()
    await fireEvent.press(screen.getAllByText('Finish').at(-1)!)
    expect(spy).toHaveBeenCalledWith(end)
    expect(useWorkoutSession.getState().buildPayload(end).duration).toBe(52 * 60)
  })

  it('asks before saving when every set is done, and can count until now', async () => {
    stale(true)
    const spy = await finish()
    expect(spy).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByRole('button', { name: 'Count until now' }))
    expect(screen.getByText('Counting until now, 1,140 min.')).toBeTruthy()
    await fireEvent.press(screen.getAllByText('Finish').at(-1)!)
    expect(spy).toHaveBeenCalledWith(undefined)
  })

  it('forgets the old end once the person goes on', async () => {
    stale(true)
    const spy = await finish()
    await fireEvent.press(screen.getByText('Keep training'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    await fireEvent.press(screen.getByLabelText('Finish'))
    expect(screen.queryByTestId('finish-left-open')).toBeNull()
    expect(spy).toHaveBeenCalledWith(undefined)
  })

  it('says nothing of it for a workout still going', async () => {
    await finish()
    expect(screen.queryByTestId('finish-left-open')).toBeNull()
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
    await fireEvent.press(screen.getByLabelText('Finish'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    return view
  }

  it('says unfinished sets will not be saved', async () => {
    const view = await openFinish()
    expect(screen.getByText('1 set is saved. The open ones are not.')).toBeTruthy()
    await view.unmount()
  })

  it('keeps the plain message while it saves, when every set is done', async () => {
    jest.spyOn(finishModule, 'finishWorkout').mockReturnValue(new Promise(() => {}))
    setCompleted([true, true, true])
    const view = await openFinish()
    expect(screen.getByText('3 of 3 sets completed. Workout will be saved.')).toBeTruthy()
    await view.unmount()
  })

  it('offers Discard, not an empty save, when nothing is completed', async () => {
    setCompleted([false, false, false])
    const view = await openFinish()
    expect(screen.getByText('Nothing done yet')).toBeTruthy()
    await fireEvent.press(screen.getByText('Leave without saving'))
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

    await fireEvent.press(screen.getByText('Set 1 done'))
    expect(pos()).toEqual(['exercise', 1, 0, false])
    expect(announce).toHaveBeenLastCalledWith(expect.stringContaining('Next: Row, set 1'))
    await act(async () => { jest.advanceTimersByTime(1000) })

    await fireEvent.press(screen.getByText('Set 1 done'))
    expect(pos()).toEqual(['exercise', 0, 1, true])
    expect(useWorkoutSession.getState().restDurationSec).toBe(75)
    expect(announce).toHaveBeenLastCalledWith(expect.stringContaining('Next: Bench Press, set 2'))
    announce.mockRestore()
    await view.unmount()
  })

  it('tags the members, names the partner, and offers Remove from superset in the menu', async () => {
    const view = await render(<GymModeWorkout />)
    expect(screen.getByText('A')).toBeTruthy()
    expect(screen.getByTestId('gym-set-of')).toHaveTextContent('Round 1 of 2')
    expect(screen.getByText('then Row')).toBeTruthy()
    expect(screen.getByLabelText('Straight to Row · set 1, no rest')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Remove from superset A'))
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(useWorkoutSession.getState().session!.exercises.map((e) => e.superset_group ?? null)).toEqual([null, null])
    await view.unmount()
  })

  it('says rest comes next on the last step of a round', async () => {
    useWorkoutSession.getState().completeSet(0, 0)
    useWorkoutSession.setState({ gymExIdx: 1, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByText('Rest 1:15')).toBeTruthy()
    expect(screen.getByLabelText(`Rest 1:15, then Bench Press · set 2`)).toBeTruthy()
    expect(screen.getByTestId('gym-plate-blue')).toBeTruthy()
    await view.unmount()
  })

  // Rest never takes the screen: the next set is up while it runs.
  it('keeps the next set on the plate while the round rest runs', async () => {
    const st = useWorkoutSession.getState()
    st.completeSet(0, 0)
    st.completeSet(1, 0)
    useWorkoutSession.setState({ gymExIdx: 0, gymSetIdx: 1 })
    st.startRest(75, 1, 0)
    const view = await render(<GymModeWorkout />)
    expect(screen.getByTestId('gym-set-plate')).toBeTruthy()
    expect(screen.getByText('1:15')).toBeTruthy()
    expect(screen.getByText('Start set 2')).toBeTruthy()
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
    expect([st.gymPhase, st.gymExIdx, st.gymSetIdx]).toEqual(['exercise', 1, 0])
    expect(s.exercises).toHaveLength(2)
    await view.unmount()
  })
})

// The catalogue's own steps are for the web alone.
describe('exercise info instructions', () => {
  beforeEach(() => { jest.replaceProperty(Platform, 'OS', 'web') })
  afterEach(() => jest.restoreAllMocks())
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
    expect(screen.getByText('2')).toBeTruthy()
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

  it('GymModeWorkout shows time and distance on the plate for a run', async () => {
    useWorkoutSession.setState({ session: typed('distance_time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByLabelText('Time')).toBeTruthy()
    expect(screen.getByLabelText('Distance')).toBeTruthy()
    expect(screen.queryByLabelText('Reps')).toBeNull()
    expect(screen.queryByLabelText('Weight')).toBeNull()
    expect(screen.getByText('Start timer')).toBeTruthy()
    await view.unmount()
  })

  it('a hold starts and stops on the main button, and stopping logs it', async () => {
    useWorkoutSession.setState({ session: typed('time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByText('Start the hold'))
    expect(useWorkoutSession.getState().session!.exercises[0].sets[0].timer_started_at).toEqual(expect.any(Number))
    await act(async () => { jest.advanceTimersByTime(65_000) })
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('1:05')
    await fireEvent.press(screen.getByText('Stop, 1:05'))
    const set = useWorkoutSession.getState().session!.exercises[0].sets[0]
    expect([set.duration, set.completed, set.timer_started_at]).toEqual([65, true, undefined])
    await view.unmount()
  })

  it('GymModeWorkout timer: start and stop are announced, and a second run adds to the first', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {})
    useWorkoutSession.setState({ session: typed('distance_time'), gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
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

})

describe('opening the gym screen', () => {
  const three = (): ActiveSession => {
    const base = session().exercises[0]
    const ex = (id: number, completed: boolean) => ({ ...base, exercise_id: id, exercise: { ...base.exercise, id, name: `Move ${id}` }, sets: base.sets.map((s) => ({ ...s, completed })) })
    return { ...session(), exercises: [ex(1, true), ex(2, false), ex(3, false)] }
  }


  it('a workout with no exercises opens on adding one', async () => {
    useWorkoutSession.getState().clearRest()
    useWorkoutSession.setState({ session: { ...session(), exercises: [] }, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
    const view = await render(<GymModeWorkout />)
    expect(screen.getByText('Add exercise')).toBeTruthy()
    expect(screen.queryByLabelText('Search exercises…')).toBeNull()
    await act(async () => { jest.advanceTimersByTime(SHEET_CLOSE_MAX_MS) })
    expect(screen.getByLabelText('Search exercises…')).toBeTruthy()
    await view.unmount()
  })

  it('How to leads back to the plate, on the same set', async () => {
    useWorkoutSession.getState().clearRest()
    const view = await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('How to'))
    await fireEvent.press(screen.getByLabelText('Close'))
    expect(useWorkoutSession.getState()).toMatchObject({ gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 1 })
    await view.unmount()
  })
})
