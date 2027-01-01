import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { addDays, i18n, todayStr, type Program, type Workout, type WorkoutSummary } from '@lyftr/shared'
import { router } from 'expo-router'
import { client, useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { History } from './History'
import { Plan } from './Plan'
import { useUses } from '../../shop/free'
import { freeAccount } from '../../testing/freeAccount'
import { OFFER_UNDO_MS } from './useOffer'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() }, useFocusEffect: jest.fn(), useNavigation: () => ({ getParent: () => undefined }) }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

const TODAY = todayStr()
const set = (id: number, to?: number) => ({ id, set_number: id, target_reps: 8, target_weight: 185, ...(to ? { suggested_reps: 8, suggested_weight: to } : {}) })
const program = (to?: number) => ({
  id: 3, name: 'Push Pull', created_at: '', current_day_index: 0, done_day_ids: [],
  days: [
    { id: 10, order_index: 0, is_rest_day: false, name: 'Push A', exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Bench Press', equipment: 'barbell' }, sets: [set(1, to), set(2, to)] }] },
    { id: 11, order_index: 1, is_rest_day: false, name: 'Pull A', exercises: [{ exercise_id: 2, exercise: { id: 2, name: 'Row', equipment: 'cable' }, sets: [set(3)] }] },
  ],
}) as unknown as Program

const summary = (over: Partial<WorkoutSummary>): WorkoutSummary => ({
  id: 5, name: 'Legs A', day: addDays(TODAY, -1), duration: 2460, exercises: [{ exercise_id: 9, sets: 4 }], volume_lbs: 1000, bests: [], ...over,
})
const settle = () => act(async () => {})

beforeEach(async () => {
  jest.restoreAllMocks()
  jest.mocked(router.navigate).mockClear()
  await i18n.changeLanguage('en')
  await mockAsyncStorage.clear()
  useWorkoutSession.setState({ session: null })
  useSettingsStore.setState((s) => ({ loaded: true, unitKnown: true, settings: { ...s.settings, weight_unit: 'lbs' }, fetch: async () => {} }))
  jest.spyOn(client.statsAPI, 'bests').mockRejectedValue(new Error('404'))
  jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([])
})

// Which of the mascot's poses the page shows.
// (An element handed on as a prop holds its whole tree, which does not serialise.)
const pose = () => JSON.stringify(screen.toJSON(), (k, v) => (k === '_owner' ? undefined : v)).match(/mascot-(\w+)/)?.[1]

describe('Plan', () => {
  const page = async (p: Program) => {
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([p])
    await render(<Plan />)
    await settle()
  }
  const startedWeight = () => useWorkoutSession.getState().session!.exercises[0].sets[0].actual_weight

  it('shows the mascot with an empty plan when there is no program', async () => {
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([])
    await render(<Plan />)
    await settle()
    expect(pose()).toBe('board')
  })

  it('starts the due day in one tap', async () => {
    await page(program())
    await fireEvent.press(screen.getByRole('button', { name: 'Start Push A' }))
    expect(useWorkoutSession.getState().session!.program_day_id).toBe(10)
    expect(router.navigate).toHaveBeenCalledWith('/workouts/active')
  })

  it('starts another day of the plan in two taps', async () => {
    await page(program())
    expect(screen.queryByRole('button', { name: 'Start Pull A' })).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Another day' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Start Pull A' }))
    expect(useWorkoutSession.getState().session!.program_day_id).toBe(11)
  })

  it.each([['with a plan', () => page(program())], ['with none', async () => {
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([])
    await render(<Plan />)
    await settle()
  }]])('starts an empty workout in one tap, %s', async (_, open) => {
    await open()
    await fireEvent.press(screen.getByRole('button', { name: 'Empty workout' }))
    expect(useWorkoutSession.getState().session).toMatchObject({ exercises: [] })
    expect(router.navigate).toHaveBeenCalledWith('/workouts/active')
  })

  it('puts the offered weight on at once, and Undo leaves the server alone', async () => {
    const resolve = jest.spyOn(client.programAPI, 'resolveSuggestions').mockResolvedValue(program())
    jest.useFakeTimers()
    await page(program(190))
    expect(screen.getByText('Ready for 5 lb more on 1 lift')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Put on' }))
    expect(screen.getByRole('button', { name: /Bench Press, 2 × 8, 190 lb, was 185 lb/ })).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }))
    await act(async () => { jest.advanceTimersByTime(OFFER_UNDO_MS) })
    expect(screen.getByRole('button', { name: /Bench Press, 2 × 8, 185 lb$/ })).toBeTruthy()
    expect(resolve).not.toHaveBeenCalled()
    jest.useRealTimers()
  })

  it('saves it when Undo has had its time, and a failed save says so', async () => {
    const resolve = jest.spyOn(client.programAPI, 'resolveSuggestions').mockRejectedValue({ response: { status: 500 } })
    jest.useFakeTimers()
    await page(program(190))
    await fireEvent.press(screen.getByRole('button', { name: 'Put on' }))
    await act(async () => { jest.advanceTimersByTime(OFFER_UNDO_MS) })
    expect(resolve).toHaveBeenCalledWith(3, { accept: [1, 2], dismiss: [] })
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Bench Press, 2 × 8, 185 lb$/ })).toBeTruthy()
    jest.useRealTimers()
  })

  it('starts with the weight just put on, without waiting for the save', async () => {
    const resolve = jest.spyOn(client.programAPI, 'resolveSuggestions').mockReturnValue(new Promise(() => {}))
    await page(program(190))
    await fireEvent.press(screen.getByRole('button', { name: 'Put on' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Start Push A' }))
    expect(startedWeight()).toBe(190)
    expect(resolve).toHaveBeenCalledTimes(1)
  })
})

describe('suggested weights without Pro', () => {
  const before = useServerStore.getState().serverUrl
  beforeEach(freeAccount)
  afterEach(() => { useServerStore.setState({ serverUrl: before }); useAuthStore.setState({ user: null }) })
  const page = async () => {
    jest.spyOn(client.programAPI, 'list').mockResolvedValue([program(190)])
    await render(<Plan />)
    await settle()
    await settle()
  }

  it('says how many are left, and counts one when it is saved, not while Undo stands', async () => {
    jest.spyOn(client.programAPI, 'resolveSuggestions').mockResolvedValue(program())
    await page()
    expect(screen.getByText('3 free suggestions left')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Put on' }))
    expect(useUses.getState().uses!.suggestions).toBe(0)
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Put on' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Start Push A' }))
    await settle()
    expect(useUses.getState().uses!.suggestions).toBe(1)
  })

  it('offers none when they are used up, and the workout is as the plan has it', async () => {
    await page()
    await act(async () => { useUses.setState((s) => ({ uses: { ...s.uses!, suggestions: 3 } })) })
    expect(screen.queryByText(/Ready for/)).toBeNull()
    expect(screen.queryByText(/free suggestion/)).toBeNull()
    await fireEvent.press(screen.getByRole('button', { name: 'Start Push A' }))
    expect(useWorkoutSession.getState().session!.exercises[0].sets[0].actual_weight).toBe(185)
  })
})

describe('History', () => {
  it('shows the mascot with the first plate, and with a magnifier once a search finds nothing', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([])
    // A search reads whole workouts.
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([])
    await render(<History />)
    await settle()
    expect(pose()).toBe('plate')
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }))
    await fireEvent.changeText(screen.getByPlaceholderText(/search/i), 'zzzz')
    await waitFor(() => expect(screen.getByText('No workouts found')).toBeTruthy())
    expect(pose()).toBe('lens')
  })

  it('says that a workout is running, and leads back to it', async () => {
    useWorkoutSession.setState({ session: { name: 'Push A', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [] } })
    await render(<History />)
    await settle()
    expect(screen.queryByText('No workouts yet')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start a workout' })).toBeNull()
    expect(screen.getByText('Your workout is running')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'Back to your workout' }))
    expect(router.navigate).toHaveBeenCalledWith('/workouts/active')
  })

  const lift = (exercise_id: number, name: string, best: object) => ({ exercise_id, name, best: { reps: 0, weight: 0, duration: 0, distance: 0, ...best } })

  it('names each exercise with its best set, three of them, counts the rest and says the bests', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([
      summary({
        bests: [{ exercise_id: 9, name: 'Squat', set_id: 1, weight: 200, reps: 5 }],
        lifts: [
          lift(1, 'Leg Press', { reps: 10, weight: 90 }), lift(2, 'Plank', { duration: 45 }), lift(3, 'Pullups', { reps: 12 }),
          lift(4, 'Run', { distance: 2414, duration: 855 }), lift(5, 'Curl', { reps: 8, weight: 20 }),
        ],
      }),
      summary({ id: 4, name: 'Run', day: addDays(TODAY, -15), exercises: [], lifts: [lift(4, 'Treadmill', { distance: 2414, duration: 855 })] }),
    ])
    const whole = jest.spyOn(client.workoutAPI, 'list')
    await render(<History />)
    await settle()
    expect(screen.getByRole('button', { name: /^Legs A, .*41 min, Leg Press 90 lb × 10, Plank 0:45, Pullups 12 reps, \+2 more, 1 best$/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Run, .*Treadmill 1\.5 mi · 14:15$/ })).toBeTruthy()
    expect(whole).not.toHaveBeenCalled()
  })

  it('still reads a row from a server whose summaries name no sets', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([
      summary({ bests: [{ exercise_id: 9, name: 'Squat', set_id: 1, weight: 200, reps: 5 }] }),
    ])
    await render(<History />)
    await settle()
    expect(screen.getByRole('button', { name: /^Legs A, .*41 min, 4 sets, 1 best$/ })).toBeTruthy()
  })

  it('reads whole workouts from a server without summaries', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockRejectedValue({ response: { status: 400 } })
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([{ id: 2, name: 'Old push', duration: 60, started_at: `${TODAY}T12:00:00Z`, tz_offset_minutes: 0, exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Bench', tracking_type: 'weight_reps' }, sets: [{ reps: 5, weight: 100 }] }] } as unknown as Workout])
    await render(<History />)
    await settle()
    expect(screen.getByRole('button', { name: /^Old push, .*Bench 100 lb × 5$/ })).toBeTruthy()
  })

  it.each([['en', /2024.* to .*2025$/], ['es', /2024.* al .*2025$/]])('gives each end of a week over New Year its own year (%s)', async (language, heading) => {
    await i18n.changeLanguage(language)
    jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([summary({ day: '2025-01-02' })])
    await render(<History />)
    await settle()
    expect(screen.getByText(heading)).toBeTruthy()
  })

  it('turns to the month in one tap and remembers it', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([summary({ day: TODAY })])
    const first = await render(<History />)
    await settle()
    await fireEvent.press(screen.getByRole('button', { name: 'Calendar' }))
    await settle()
    expect(screen.getByRole('button', { name: /, Legs A$/ })).toBeTruthy()
    await first.unmount()
    await render(<History />)
    await settle()
    expect(screen.getByRole('button', { name: 'Wall' })).toBeTruthy()
  })
})
