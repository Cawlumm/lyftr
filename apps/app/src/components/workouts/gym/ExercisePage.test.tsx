import * as finishModule from '../../../lib/finishWorkout'
// The promises of the design's check script that live on this page.
import { StyleSheet } from 'react-native'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { i18n, type ActiveSession, type ActiveSessionExercise, type ActiveSessionSet } from '@lyftr/shared'
import { useAuthStore, useLastSets, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { haptic } from '../../../lib/haptics'
import { typeOnPad } from '../../../testing/pad'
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

// A whole rest goes by frame by frame, with him breathing through it: near 5 s on a busy machine.
jest.setTimeout(20_000)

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
// A set as a person logs it: the rest before it is over with first, and no two taps are one.
const log = async () => {
  await wait(1000)
  if (store().restEndsAt != null) { await press(); await wait(1000) }
  await press()
}
// The name's own actions, which a screen reader offers in place of the swipe.
const turn = (actionName: 'next' | 'previous') => fireEvent(screen.getByTestId('gym-exercise-switcher'), 'accessibilityAction', { nativeEvent: { actionName } })
// A finger across the plate, through the view's own responder handlers as RN's touch system would.
async function swipe(fromX: number, toX: number, dy = 0) {
  const view = () => screen.getByTestId('gym-swipe').props
  let ts = 1
  const event = (x: number, y: number, px: number, py: number) => {
    ts += 16
    return {
      nativeEvent: { touches: [], changedTouches: [] },
      touchHistory: {
        numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: ts,
        touchBank: [{ touchActive: true, startPageX: fromX, startPageY: 100, startTimeStamp: 1, currentPageX: x, currentPageY: y, currentTimeStamp: ts, previousPageX: px, previousPageY: py, previousTimeStamp: ts - 16 }],
      },
    }
  }
  let taken = false
  await act(async () => {
    view().onStartShouldSetResponderCapture(event(fromX, 100, fromX, 100))
    taken = view().onMoveShouldSetResponderCapture(event(toX, 100 + dy, fromX, 100))
    if (!taken) return
    view().onResponderGrant(event(toX, 100 + dy, toX, 100 + dy))
    view().onResponderMove(event(toX, 100 + dy, toX, 100 + dy))
    view().onResponderRelease(event(toX, 100 + dy, toX, 100 + dy))
  })
  return taken
}
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })

beforeEach(async () => {
  jest.useFakeTimers()
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, weight_unit: 'lbs', rest_enabled: true, workout_layout: 'gym' } }))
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
      await log()
    }
    expect(heights.size).toBe(1)
    expect(words[0]).toBe('Set 1 done, 185 lb × 8')
    expect(words[1]).toBe('Start set 2, 185 lb × 8')
    expect(words.slice(4)).toEqual(['Next: Overhead Press'])
  })

  it('counts eight presses in one frame as one set, and leaves its rest running', async () => {
    await two()
    const button = main()
    await act(async () => { for (let i = 0; i < 8; i++) button.props.onClick?.({ nativeEvent: {} }) })
    expect(done()).toEqual([true, false, false, false])
    expect(store().restEndsAt).not.toBeNull()
  })

  it('logs nothing while the rest runs: the first tap starts the set, a double tap no more than that', async () => {
    await two()
    await press()
    await wait(1000)
    expect(main()).toHaveTextContent('Start set 2')
    expect(StyleSheet.flatten(main().props.style).backgroundColor).toBe('transparent')
    await press()
    await press()
    expect(done()).toEqual([true, false, false, false])
    expect(store().restEndsAt).toBeNull()
    expect(main()).toHaveTextContent('Set 2 done')
    expect(StyleSheet.flatten(main().props.style).backgroundColor).not.toBe('transparent')
    await wait(1000)
    await press()
    expect(done()).toEqual([true, true, false, false])
  })

  it('says a paused rest is one too, and logs again by itself once a rest is over', async () => {
    await two()
    await press()
    await fireEvent.press(screen.getByLabelText('Pause rest timer'))
    expect(main()).toHaveTextContent('Start set 2')
    await fireEvent.press(screen.getByLabelText('Resume rest timer'))
    await wait(120_500)
    expect(main()).toHaveTextContent('Set 2 done')
  })

  it('a double tap does not log both halves of a superset round', async () => {
    await open(exercise(1, 'Bench Press', sets(2), { superset_group: 1 }), exercise(2, 'Row', sets(2), { superset_group: 1 }))
    await press()
    await press()
    expect([done(), done(1)]).toEqual([[true, false], [false, false]])
  })

  it('buzzes a set, and doubly the last of an exercise', async () => {
    const commit = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    const success = jest.spyOn(haptic, 'success').mockImplementation(() => {})
    await open(exercise(1, 'Bench Press', sets(2)))
    await press()
    expect([commit.mock.calls.length, success.mock.calls.length]).toEqual([1, 0])
    await log()
    expect([commit.mock.calls.length, success.mock.calls.length]).toEqual([1, 1])
    commit.mockRestore(); success.mockRestore()
  })
})

describe('rest', () => {
  it('never takes the screen: the next set starts its own', async () => {
    await two()
    expect(screen.getByText('Rest 2:00')).toBeTruthy()
    await press()
    await wait(113_000)
    expect(screen.getByTestId('gym-set-plate')).toBeTruthy()
    expect(screen.getByTestId('gym-rest-clock').props.children).toBe('0:07')
    expect(screen.getByTestId('gym-rim', { includeHiddenElements: true })).toBeTruthy()
    await log()
    expect([store().restSetIdx, screen.getByTestId('gym-rest-clock').props.children]).toEqual([1, '2:00'])
    await fireEvent.press(screen.getByLabelText('Pause rest timer'))
    expect(store().restPausedRemainingMs).not.toBeNull()
    await fireEvent.press(screen.getByLabelText('Extend rest by 15 seconds'))
    await fireEvent.press(screen.getByLabelText('Skip'))
    expect(screen.getByText('Rest 2:00')).toBeTruthy()
  })

  it('says it is over, and what is next, for six seconds; then the quiet line is back', async () => {
    const buzz = jest.spyOn(haptic, 'restOver').mockImplementation(() => {})
    await two()
    await press()
    await wait(120_500)
    const over = within(screen.getByTestId('gym-rest-over'))
    expect(over.getByText('Rest is over')).toBeTruthy()
    expect(over.getByText('Set 2 of 4')).toBeTruthy()
    await wait(5000)
    expect(screen.getByTestId('gym-rest-over')).toBeTruthy()
    for (let i = 0; i < 16; i++) await wait(100)
    expect(screen.queryByTestId('gym-rest-over')).toBeNull()
    expect(screen.getByText('Rest 2:00')).toBeTruthy()
    buzz.mockRestore()
  })

  it("after an exercise's last set shows what comes next once, running and over", async () => {
    await open(exercise(1, 'Bench Press', sets(1)), exercise(2, 'Overhead Press', sets(3)))
    await press()
    // Its name and plate are up already, so the button and the rest do not say it again.
    expect(main()).toHaveTextContent('Next exercise')
    expect(main().props.accessibilityLabel).toBe('Next: Overhead Press')
    expect(screen.getAllByText('Overhead Press')).toHaveLength(1)
    expect(screen.queryByText('Next: Overhead Press')).toBeNull()
    await wait(120_500)
    expect(screen.getByTestId('gym-rest-over')).toBeTruthy()
    expect(screen.queryByText('Next: Overhead Press')).toBeNull()
  })

  it('starts none after the last open set of the workout, and ends the one running', async () => {
    await open(exercise(1, 'Bench Press', sets(2)))
    await press()
    expect(store().restEndsAt).not.toBeNull()
    await log()
    expect(store().restEndsAt).toBeNull()
    expect(screen.queryByTestId('gym-rest-clock')).toBeNull()
    expect(screen.getByText('Finish workout')).toBeTruthy()
    // A set added after the end starts none by itself.
    await act(async () => { store().addSet(0) })
    expect(store().restEndsAt).toBeNull()
  })
})

describe('on the phone', () => {
  it('names no next exercise while one is being done out of turn', async () => {
    await open(exercise(1, 'Bench Press', sets(1)), exercise(2, 'Deadlift', sets(3)), exercise(3, 'Plank', sets(3)))
    await press()
    await act(async () => { store().setGymState('exercise', 2, 0) })
    expect(screen.getByTestId('gym-rest-clock')).toBeTruthy()
    expect(screen.queryByText('Next: Deadlift')).toBeNull()
    await wait(120_500)
    expect(screen.getByTestId('gym-rest-over')).toBeTruthy()
    expect(screen.queryByText('Next: Deadlift')).toBeNull()
  })

  it('does not call the lift one is on the next one, with the rest before it still running', async () => {
    await open(exercise(1, 'Bench Press', sets(1)), exercise(2, 'Overhead Press', sets(3)))
    await press()
    await act(async () => { store().setGymState('exercise', 1, 0) })
    expect(screen.getByTestId('gym-rest-clock')).toBeTruthy()
    expect(screen.queryByText('Next: Overhead Press')).toBeNull()
    await wait(120_500)
    expect(within(screen.getByTestId('gym-rest-over')).getByText('Set 1 of 3')).toBeTruthy()
    expect(screen.queryByText('Next: Overhead Press')).toBeNull()
  })

  it('the next exercise takes the rest notice with it', async () => {
    await open(exercise(1, 'Bench Press', sets(1)), exercise(2, 'Overhead Press', sets(3)))
    await press()
    await wait(120_500)
    expect(screen.getByTestId('gym-rest-over')).toBeTruthy()
    expect(main().props.accessibilityLabel).toBe('Next: Overhead Press')
    await press()
    expect(screen.queryByTestId('gym-rest-over')).toBeNull()
    expect(screen.queryByText('Next: Overhead Press')).toBeNull()
  })

  it('Undo of a removed set stays on the set one was on', async () => {
    await open(exercise(1, 'Bench Press', sets(4)))
    await press()
    expect(store().gymSetIdx).toBe(1)
    await act(async () => { store().removeSet(0, 2) })
    await fireEvent.press(screen.getByTestId('gym-undo'))
    expect([store().session!.exercises[0].sets.length, store().gymSetIdx]).toEqual([4, 1])
    expect(main()).toHaveTextContent('Start set 2')
  })

  it('says its last ten seconds in a colour that reads', async () => {
    await two()
    await press()
    await wait(113_000)
    expect(StyleSheet.flatten(screen.getByTestId('gym-rest-clock').props.style).color).toBe('#854d0e')
  })
})

describe('the one place under the plate', () => {
  const inSlot = () => within(screen.getByTestId('gym-slot'))
  beforeEach(() => { useLastSets.setState({ known: true, last: {} }) })
  afterEach(() => { useLastSets.setState({ known: false }) })

  it('holds the card, then the rest, then the quiet line, and a warm-up takes the card only for its rest', async () => {
    const warm = sets(3)
    warm[0].is_warmup = true
    await open(exercise(1, 'Bench Press', warm))
    expect(inSlot().getByTestId('gym-first-time')).toBeTruthy()
    expect(inSlot().queryByTestId('gym-rest-strip')).toBeNull()
    await press()
    expect(inSlot().queryByTestId('gym-first-time')).toBeNull()
    expect(inSlot().getByTestId('gym-rest-clock')).toBeTruthy()
    await fireEvent.press(screen.getByLabelText('Skip'))
    expect(inSlot().getByTestId('gym-first-time')).toBeTruthy()
    await log()
    await fireEvent.press(screen.getByLabelText('Skip'))
    expect(inSlot().queryByTestId('gym-first-time')).toBeNull()
    expect(inSlot().getByTestId('gym-rest-line')).toBeTruthy()
  })

  it("puts a picked done set's actions over a running rest", async () => {
    await two()
    await press()
    await fireEvent.press(screen.getByTestId('gym-plate-slot-0-0'))
    expect(inSlot().getByTestId('gym-action-row')).toBeTruthy()
    expect(inSlot().queryByTestId('gym-rest-strip')).toBeNull()
  })
})

describe('removing a set', () => {
  it('takes the last set still to do, with its numbers back on Undo', async () => {
    await two()
    await press()
    await act(async () => { store().updateSet(0, 3, 'actual_reps', 5) })
    await fireEvent.press(screen.getByLabelText('Remove Set 4'))
    expect(done()).toEqual([true, false, false])
    // The rest the set before started goes on.
    expect(store().restEndsAt).not.toBeNull()
    await fireEvent.press(screen.getByTestId('gym-undo'))
    expect(done()).toEqual([true, false, false, false])
    expect(store().session!.exercises[0].sets[3].actual_reps).toBe(5)
  })

  it('is not offered for the only set, nor with every set done', async () => {
    await open(exercise(1, 'Bench Press', sets(1)), exercise(2, 'Overhead Press', sets(2, { completed: true })))
    expect(screen.queryByTestId('gym-remove-set')).toBeNull()
    await turn('next')
    expect(screen.queryByTestId('gym-remove-set')).toBeNull()
    expect(screen.getByTestId('gym-add-set')).toBeTruthy()
  })

  it('stands beside Add set in the list too', async () => {
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
    await two()
    await fireEvent.press(screen.getByLabelText('Remove set, Bench Press'))
    expect(done()).toEqual([false, false, false])
    await fireEvent.press(screen.getByTestId('gym-undo'))
    expect(done()).toEqual([false, false, false, false])
  })
})

describe('the row under it', () => {
  it('undo takes the last set back, from wherever one is, with the rest it had ended', async () => {
    await two()
    await press()
    await wait(35_500)
    // Ticked in the list, which needs no start.
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
    await wait(500)
    await fireEvent.press(screen.getByLabelText('Complete set 2, Bench Press'))
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'gym' } }))
    await wait(500)
    await wait(1100)
    await turn('next')
    await fireEvent.press(screen.getByLabelText('Undo'))
    expect([store().gymExIdx, store().gymSetIdx, ...done()]).toEqual([0, 1, true, false, false, false])
    expect(screen.getByTestId('gym-rest-clock').props.children).toBe('1:23')
    expect(main()).toHaveTextContent('Start set 2')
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
    for (let i = 0; i < 3; i++) await log()
    await fireEvent.press(screen.getByLabelText(/^Set 2, done/))
    await fireEvent.press(screen.getByLabelText('Increase reps'))
    expect(screen.getByText('Back to set 4')).toBeTruthy()
    for (const name of ['Not done', 'Warm-up', 'Effort (RPE)', 'Remove']) expect(screen.getByLabelText(name)).toBeTruthy()
    await press()
    expect(store().session!.exercises[0].sets.map((s) => [s.actual_reps, s.completed])).toEqual([[8, true], [9, true], [8, true], [8, false]])
    expect(main()).toHaveTextContent('Start set 4')
  })
})

describe('plus on an empty barbell lift', () => {
  it('gives the bar first, then the next weight it loads, and nothing again on the way down', async () => {
    await open(exercise(1, 'Bench Press', sets(1, { target_weight: 0, actual_weight: 0 })))
    const weight = () => store().session!.exercises[0].sets[0].actual_weight
    await fireEvent.press(screen.getByLabelText('Increase weight'))
    expect(weight()).toBe(45)
    await fireEvent.press(screen.getByLabelText('Increase weight'))
    expect(weight()).toBe(50)
    await fireEvent.press(screen.getByLabelText('Decrease weight'))
    await fireEvent.press(screen.getByLabelText('Decrease weight'))
    expect(weight()).toBe(0)
  })
})

describe('a timed hold in the list', () => {
  it('keeps its goal in sight while the clock runs', async () => {
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: 'list' } }))
    const hold = sets(1, { target_weight: 0, actual_weight: 0, target_reps: 0, actual_reps: 0, target_duration: 20, duration: 0, timer_started_at: Date.now() })
    await open(exercise(1, 'Plank', hold, {}, 'time'))
    await wait(29_000)
    expect(screen.getByText('Goal 0:20')).toBeTruthy()
  })
})

describe('a dumbbell weight on the plate', () => {
  const lift = (name: string) => exercise(1, name, sets(1), { exercise: { id: 1, name, muscle_group: 'chest', equipment: 'dumbbell' } as never })

  it('is per dumbbell where two are held', async () => {
    await open(lift('Hammer Curls'))
    expect(screen.getByText('lb per dumbbell')).toBeTruthy()
  })

  it('is plain where one is held', async () => {
    await open(lift('Bent-Arm Dumbbell Pullover'))
    expect(screen.queryByText('lb per dumbbell')).toBeNull()
    expect(screen.getByText('lb')).toBeTruthy()
  })
})

describe('the sideways swipe over the plate', () => {
  it('goes to the next exercise leftwards and back rightwards', async () => {
    await two()
    await swipe(300, 150)
    expect(store().gymExIdx).toBe(1)
    await swipe(100, 260)
    expect(store().gymExIdx).toBe(0)
  })

  it('leaves the left edge to the back gesture, and an up-and-down drag to the scroll', async () => {
    await two()
    expect(await swipe(10, 200)).toBe(false)
    expect(await swipe(300, 150, 120)).toBe(false)
    expect(store().gymExIdx).toBe(0)
  })

  it('works over the whole middle of the page: the bar, the plate and what stands under it, and not the foot row', async () => {
    await two()
    const area = within(screen.getByTestId('gym-swipe'))
    for (const id of ['gym-set-bar', 'gym-info-line', 'gym-set-plate', 'gym-rest-strip', 'gym-slot']) expect(area.getByTestId(id)).toBeTruthy()
    expect(area.queryByTestId('gym-foot')).toBeNull()
  })

  it('has the same two moves for a screen reader, and none with one exercise', async () => {
    await two()
    await turn('next')
    expect(store().gymExIdx).toBe(1)
    await turn('previous')
    expect(store().gymExIdx).toBe(0)
    expect(screen.getByTestId('gym-exercise-switcher').props.accessibilityActions.map((a: { label: string }) => a.label)).toEqual(['Previous exercise', 'Next exercise'])
  })
})

describe('the foot', () => {
  it('keeps undo, the main button and the list in one row, with nothing under it', async () => {
    await two()
    const foot = () => within(screen.getByTestId('gym-foot'))
    expect(foot().getByTestId('gym-undo')).toBeTruthy()
    expect(foot().getByTestId('gym-main-button')).toBeTruthy()
    await fireEvent.press(foot().getByLabelText('Show as a list'))
    expect(foot().getByLabelText('Show one set at a time')).toBeTruthy()
    expect(screen.queryByTestId('gym-action-row')).toBeNull()
  })

  it('says which set this is under the bar, beside last time', async () => {
    await two()
    expect(screen.getByTestId('gym-set-of')).toHaveTextContent('Set 1 of 4')
    await press()
    expect(screen.getByTestId('gym-set-of')).toHaveTextContent('Set 2 of 4')
  })
})

describe('swap', () => {
  const openSwap = async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    await fireEvent.press(screen.getByText('Swap exercise'))
    await wait(1000)
  }

  it('opens the picker on the same muscle, for today only', async () => {
    await two()
    await openSwap()
    expect(screen.getByText('Swap Bench Press')).toBeTruthy()
    expect(screen.getByText('For today only. Your program stays as it is.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Chest', selected: true })).toBeTruthy()
  })

  it('has nothing to swap once every set is done', async () => {
    await open(exercise(1, 'Bench Press', sets(2, { completed: true })))
    await fireEvent.press(screen.getByRole('button', { name: 'More options' }))
    expect(screen.queryByText('Swap exercise')).toBeNull()
  })
})

describe('the plate and the bar', () => {
  it('enters a first weight once for every set', async () => {
    await open(exercise(1, 'Leg Press', sets(3, { actual_weight: 0, target_weight: 0 })))
    await press()
    expect(done()).toEqual([false, false, false])
    // The keys are up on the weight, and the button goes on to the reps.
    await typeOnPad(null, '140')
    expect(main().props.accessibilityLabel).toBe('Next, reps')
    await press()
    await press()
    expect(store().session!.exercises[0].sets.map((s) => [s.actual_weight, s.completed])).toEqual([[140, true], [140, false], [140, false]])
  })

  it('logs without a weight on a second press', async () => {
    await open(exercise(1, 'Leg Press', sets(2, { actual_weight: 0, target_weight: 0 })))
    await press()
    // On to the reps, where it says what it will do.
    await press()
    expect(main().props.accessibilityLabel).toContain('Log without weight')
    await wait(1000)
    await press()
    expect(done()).toEqual([true, false])
  })

  it('in phone mode, asked for a weight and given none, logs on the next press', async () => {
    useAuthStore.setState({ place: 'phone' })
    await open(exercise(1, 'Leg Press', sets(2, { actual_weight: 0, target_weight: 0 })))
    await press()
    expect(main().props.accessibilityLabel).toContain('Log without weight')
    await wait(1000)
    await press()
    expect(done()).toEqual([true, false])
    expect(store().session!.exercises[0].sets[0]).toMatchObject({ actual_weight: 0, actual_reps: 8 })
    useAuthStore.setState({ place: null })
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
    for (let i = 0; i < 4; i++) await log()
    const bar = () => within(screen.getByTestId('gym-set-bar'))
    expect(bar().getByLabelText('4 done')).toBeTruthy()
    expect(bar().getByLabelText('3 to go')).toBeTruthy()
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
    await log()
    expect([store().gymExIdx, store().restEndsAt != null]).toEqual([0, true])
    await log()
    expect([store().gymExIdx, store().restEndsAt]).toEqual([1, null])
  })

  it('a superset says with what, that no rest comes between, and the round; the partner is a tap away', async () => {
    await open(
      exercise(1, 'Bench Press', sets(3), { superset_group: 1 }),
      exercise(2, 'Barbell Row', sets(3), { superset_group: 1 }),
      exercise(3, 'Curl', sets(3)),
    )
    const line = () => screen.queryByTestId('gym-superset-line')
    const round = () => screen.getByTestId('gym-set-of')
    const front = () => screen.getByTestId('gym-exercise-switcher')
    expect(line()).toHaveTextContent('Superset with Barbell RowNo rest between')
    expect(round()).toHaveTextContent('Round 1 of 3')
    // Its partner's plate stands behind, in its own colour, for the eye only.
    expect(screen.queryByTestId('gym-plate-behind')).toBeNull()
    expect(screen.getByTestId('gym-plate-behind', { includeHiddenElements: true })).toBeTruthy()
    // Three rings to come for one and three for the other, less the one being done.
    const rings = screen.getAllByTestId('gym-set-planned', { includeHiddenElements: true }).map((r) => StyleSheet.flatten(r.props.style).borderColor)
    expect(rings).toHaveLength(5)
    expect(new Set(rings).size).toBe(2)
    await fireEvent.press(line()!)
    expect(front()).toHaveTextContent(/Barbell Row/)
    expect(line()).toHaveTextContent('Superset with Bench PressNo rest between')
    expect(round()).toHaveTextContent('Round 1 of 3')
    await act(async () => { store().setGymState('exercise', 2, 0) })
    expect(line()).toBeNull()
    expect(round()).toHaveTextContent('Set 1 of 3')
    expect(screen.queryByTestId('gym-plate-behind', { includeHiddenElements: true })).toBeNull()
  })

  it('on a narrow phone the partner has the line to itself, and a screen reader still hears it all', async () => {
    const screenAt = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 568, scale: 2, fontScale: 1 })
    await open(exercise(1, 'Bench Press', sets(3), { superset_group: 1 }), exercise(2, 'Barbell Row', sets(3), { superset_group: 1 }))
    expect(screen.getByTestId('gym-superset-line')).toHaveTextContent('Barbell RowSuperset, no rest between')
    expect(screen.getByLabelText('Superset with Barbell Row, No rest between')).toBeTruthy()
    screenAt.mockRestore()
  })

  it('the lift done goes to the back with its numbers on, and none of it can be pressed or read', async () => {
    await open(
      exercise(1, 'Bench Press', sets(2), { superset_group: 1 }),
      exercise(2, 'Barbell Row', sets(2, { target_weight: 90, actual_weight: 90 }), { superset_group: 1 }),
    )
    const behind = () => screen.getByTestId('gym-plate-behind', { includeHiddenElements: true })
    expect(behind()).toHaveTextContent('')
    await press()
    expect(behind()).toHaveTextContent('lb185reps8')
    expect(screen.queryByText('185')).toBeNull()
  })

  it('at sixteen sets and four moves on, ends at Finish, which saves with no question', async () => {
    await open(exercise(1, 'A', sets(4)), exercise(2, 'B', sets(3)), exercise(3, 'C', sets(3)), exercise(4, 'D', sets(3)), exercise(5, 'E', sets(3)))
    for (let i = 0; i < 16 + 4; i++) await log()
    expect(store().session!.exercises.flatMap((e) => e.sets).every((s) => s.completed)).toBe(true)
    const finish = jest.spyOn(finishModule, 'finishWorkout').mockReturnValue(new Promise(() => {}))
    // Not at once: a double tap on the last set is not an answer to Finish.
    await wait(800)
    await press()
    await wait(1000)
    expect(finish).toHaveBeenCalledTimes(1)
  })
})
