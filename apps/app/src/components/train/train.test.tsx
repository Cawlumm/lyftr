import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { addDays, i18n, todayStr, type Program, type Workout, type WorkoutSummary } from '@lyftr/shared'
import { router } from 'expo-router'
import { client, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { History } from './History'
import { Plan } from './Plan'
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

  it('starts the due day in one tap, and another day of the round in two', async () => {
    await page(program())
    await fireEvent.press(screen.getByRole('button', { name: 'Start Push A' }))
    expect(useWorkoutSession.getState().session!.program_day_id).toBe(10)
    expect(router.navigate).toHaveBeenCalledWith('/workouts/active')
    await act(async () => useWorkoutSession.setState({ session: null }))
    await fireEvent.press(screen.getByRole('button', { name: 'Pull A, later' }))
    await fireEvent.press(screen.getByRole('button', { name: 'Start Pull A' }))
    expect(useWorkoutSession.getState().session!.program_day_id).toBe(11)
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

  it('draws each workout under its week with its length, sets and bests', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockResolvedValue([
      summary({ bests: [{ exercise_id: 9, name: 'Squat', set_id: 1, weight: 200, reps: 5 }] }),
      summary({ id: 4, name: 'Run', day: addDays(TODAY, -15), exercises: [], cardio_meters: 2414, cardio_seconds: 855 }),
    ])
    await render(<History />)
    await settle()
    expect(screen.getByRole('button', { name: /^Legs A, .*41 min, 4 sets, 1 best$/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Run, .*1\.5 mi, 14:15$/ })).toBeTruthy()
  })

  it('reads whole workouts from a server without summaries', async () => {
    jest.spyOn(client.workoutAPI, 'summaries').mockRejectedValue({ response: { status: 400 } })
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([{ id: 2, name: 'Old push', duration: 60, started_at: `${TODAY}T12:00:00Z`, tz_offset_minutes: 0, exercises: [{ exercise_id: 1, sets: [{ reps: 5, weight: 100 }] }] } as unknown as Workout])
    await render(<History />)
    await settle()
    expect(screen.getByRole('button', { name: /^Old push, .*1 set/ })).toBeTruthy()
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
