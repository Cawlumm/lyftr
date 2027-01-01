import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { router } from 'expo-router'
import { client, editQueues, useSettingsStore, useWorkoutSession } from './lyftr'
import WorkoutDetail from '../../app/(tabs)/workouts/[id]'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: '9' }),
  useFocusEffect: jest.fn(),
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})
let mockInfo: Record<string, unknown> = {}
jest.mock('./lyftr', () => ({ ...jest.requireActual('./lyftr'), useServerInfo: () => mockInfo }))

const set = (id: number, weight: number, extra = {}) => ({ id, set_number: 1, reps: 5, weight, duration: 0, distance: 0, rpe: 0, is_warmup: false, ...extra })
const bench = (sets: object[]) => ({ id: 1, exercise_id: 1, exercise: { id: 1, name: 'Bench Press', equipment: 'barbell' }, notes: '', rest_seconds: 120, sets })
const run = { id: 2, exercise_id: 2, exercise: { id: 2, name: 'Run', tracking_type: 'distance_time' }, notes: '', rest_seconds: 0, sets: [set(21, 0, { reps: 0, duration: 1800, distance: 4110 })] }
const workout = () => ({
  id: 9, name: 'Mixed day', notes: '', duration: 3600, started_at: '2026-03-10T12:00:00Z', tz_offset_minutes: 0,
  exercises: [bench([set(11, 135), set(12, 140, { set_number: 2 })]), run],
})
const answer = (sets: object[]) => ({ workout_id: 9, workout_exercise_id: 1, sets })

const settle = () => act(async () => {})
const press = async (name: string | RegExp) => { await fireEvent.press(screen.getByRole('button', { name })); await settle() }
const show = async () => {
  const view = await render(<WorkoutDetail />)
  await screen.findByRole('button', { name: 'Mixed day, rename' })
  return view
}
// Tap the first set, one step up, close.
const heavier = async (label: RegExp) => {
  await press(label)
  await press('Increase weight')
  await press('Done')
}

let updateSet: jest.SpyInstance
beforeEach(async () => {
  jest.restoreAllMocks()
  editQueues.clear()
  mockInfo = { workout_edits: true }
  await i18n.changeLanguage('en')
  useWorkoutSession.setState({ session: null })
  useSettingsStore.setState((s) => ({ loaded: true, unitKnown: true, loadFailed: false, fetch: async () => {}, settings: { ...s.settings, weight_unit: 'lbs' } }))
  jest.spyOn(client.workoutAPI, 'get').mockImplementation(async () => workout() as never)
  updateSet = jest.spyOn(client.workoutAPI, 'updateSet').mockImplementation(async (_w, setId, patch) =>
    answer([set(11, 135, setId === 11 ? patch : {}), set(12, 140, { set_number: 2, ...(setId === 12 ? patch : {}) })]) as never)
})
afterEach(() => jest.useRealTimers())

it('names the back control generically, as a button', async () => {
  await show()
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()
})

it('says the sets, the weight moved and the distance in whole numbers, in Spanish too', async () => {
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue({ ...workout(), exercises: [bench([set(11, 2710)]), run] } as never)
  await i18n.changeLanguage('es')
  await render(<WorkoutDetail />)
  expect(await screen.findByText(/13\.550 lb, 2,55 mi/)).toBeTruthy()
})

it('writes each set on its plate in the reader\'s unit', async () => {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'kg' } }))
  await show()
  expect(screen.getByRole('button', { name: 'Set 1, 61.2 kg, 5 reps' })).toBeTruthy()
})

it('shows two quick changes at once and sends them in order', async () => {
  let first!: () => void
  updateSet.mockImplementationOnce(() => new Promise((resolve) => { first = () => resolve(answer([set(11, 140), set(12, 140)])) }) as never)
  await show()
  await heavier(/^Set 1, 135 lb/)
  await heavier(/^Set 1, 140 lb/)
  expect(screen.getByRole('button', { name: /^Set 1, 145 lb/ })).toBeTruthy()
  expect(updateSet).toHaveBeenCalledTimes(1)
  await act(async () => first())
  expect(updateSet.mock.calls.map((c) => c[2])).toEqual([{ weight: 140 }, { weight: 145 }])
})

it('puts a refused change back and says why', async () => {
  updateSet.mockRejectedValue({ response: { status: 422, data: { error: 'weight is too high', code: 'INVALID_WEIGHT' } } })
  await show()
  await heavier(/^Set 1, 135 lb/)
  expect(screen.getByRole('button', { name: /^Set 1, 135 lb/ })).toBeTruthy()
  expect(screen.getByText('weight is too high')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
})

it('keeps a change on screen with no signal, says so, and sends it on Try again', async () => {
  updateSet.mockRejectedValueOnce(new Error('Network Error'))
  await show()
  await heavier(/^Set 1, 135 lb/)
  expect(screen.getByText(/sets wait on this phone/)).toBeTruthy()
  expect(screen.getByRole('button', { name: /^Set 1, 140 lb/ })).toBeTruthy()
  await press('Try again')
  expect(updateSet).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(/sets wait on this phone/)).toBeNull()
})

it('takes a changed set back with Undo, to the stored weight', async () => {
  await show()
  await heavier(/^Set 1, 135 lb/)
  await press('Undo')
  expect(updateSet.mock.calls[1][2]).toEqual({ weight: 135 })
})

it('brings a removed set back where it was, under a new client_id', async () => {
  jest.spyOn(client.workoutAPI, 'removeSet').mockResolvedValue(answer([set(12, 140)]) as never)
  const add = jest.spyOn(client.workoutAPI, 'addSet').mockResolvedValue(answer([set(30, 135), set(12, 140)]) as never)
  await show()
  await press(/^Set 1, 135 lb/)
  await press('Remove set 1')
  expect(screen.queryByRole('button', { name: /135 lb/ })).toBeNull()
  await press('Undo')
  expect(add).toHaveBeenCalledWith(9, 1, expect.objectContaining({ weight: 135, reps: 5, set_number: 1, client_id: expect.any(String) }))
  expect(screen.getByRole('button', { name: /^Set 1, 135 lb/ })).toBeTruthy()
})

it('removes an exercise through the full update and Undo gives it back', async () => {
  const update = jest.spyOn(client.workoutAPI, 'update').mockImplementation(async (_id, data) => ({
    ...workout(), ...data,
    exercises: data.exercises.map((e: { exercise_id: number; sets: object[] }, i: number) => ({ ...e, id: 50 + i, exercise: (e.exercise_id === 1 ? bench([]) : run).exercise })),
  }) as never)
  await show()
  await press('Options for Run')
  await press('Remove exercise')
  await act(() => new Promise((r) => setTimeout(r, 900)))
  expect(update.mock.calls[0][1].exercises.map((e: { exercise_id: number }) => e.exercise_id)).toEqual([1])
  expect(screen.queryByText('Run')).toBeNull()
  await press('Undo')
  expect(update.mock.calls[1][1].exercises.map((e: { exercise_id: number }) => e.exercise_id)).toEqual([1, 2])
  expect(screen.getByText('Run')).toBeTruthy()
})

it('saves through the whole workout on a server without the one-part requests', async () => {
  mockInfo = {}
  const update = jest.spyOn(client.workoutAPI, 'update').mockResolvedValue(workout() as never)
  await show()
  await heavier(/^Set 1, 135 lb/)
  expect(updateSet).not.toHaveBeenCalled()
  expect(update.mock.calls[0][1]).toMatchObject({ tz_offset_minutes: 0, exercises: [{ sets: [{ weight: 140 }, { weight: 140 }] }, {}] })
})

it('marks the sets the server calls bests', async () => {
  mockInfo = { workout_edits: true, workout_summaries: true }
  jest.spyOn(client.workoutAPI, 'summary').mockResolvedValue({ bests: [{ exercise_id: 1, name: 'Bench Press', set_id: 12, weight: 140, reps: 5 }] } as never)
  await show()
  expect(await screen.findByRole('button', { name: 'Set 2, 140 lb, 5 reps, new best' })).toBeTruthy()
  expect(screen.getAllByTestId('set-disc-best')).toHaveLength(1)
  expect(screen.getByText(/1 best/)).toBeTruthy()
})

it('calls a set\'s effort by the word the workout uses', async () => {
  await show()
  await press(/^Set 2, 140 lb/)
  expect(screen.getByRole('button', { name: 'Effort (RPE)' })).toBeTruthy()
  expect(screen.queryByText('Effort')).toBeNull()
})

it('starts the same workout again with nothing ticked', async () => {
  await show()
  await press('Do it again')
  expect(useWorkoutSession.getState().session?.exercises[0].sets.map((s) => [s.actual_weight, s.completed])).toEqual([[135, false], [140, false]])
  expect(router.navigate).toHaveBeenCalledWith('/workouts/active')
})

it('keeps a waiting change to a set just added when the page is left and opened again', async () => {
  const added = [set(11, 135), set(12, 140), set(30, 140)]
  jest.spyOn(client.workoutAPI, 'addSet').mockResolvedValue(answer(added) as never)
  const view = await show()
  await press(/^Set 2, 140 lb/)
  await press('Add set')
  updateSet.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue(answer(added) as never)
  await heavier(/^Set 3, 140 lb/)
  await view.unmount()
  jest.spyOn(client.workoutAPI, 'get').mockResolvedValue({ ...workout(), exercises: [bench(added), run] } as never)
  await show()
  expect(screen.getByRole('button', { name: /^Set 3, 145 lb/ })).toBeTruthy()
  await press('Try again')
  expect(updateSet).toHaveBeenLastCalledWith(9, 30, { weight: 145 })
})

// What the old edit page did: order, supersets, rest and an exercise's note.
const full = () => jest.spyOn(client.workoutAPI, 'update').mockImplementation(async (_id, data) => ({
  ...workout(), ...data,
  exercises: data.exercises.map((e: { exercise_id: number; sets: object[] }, i: number) => ({ ...e, id: 50 + i, exercise: (e.exercise_id === 1 ? bench([]) : run).exercise })),
}) as never)
const pick = async (menu: string, item: string | RegExp) => {
  await press(menu)
  await press(item)
  await act(() => new Promise((r) => setTimeout(r, 900)))
}
const sent = (spy: jest.SpyInstance, call = 0) => spy.mock.calls[call][1].exercises.map((e: { exercise_id: number; superset_group: number | null }) => [e.exercise_id, e.superset_group])

it('joins two exercises to a superset and splits them again', async () => {
  const update = full()
  await show()
  await pick('Options for Bench Press', 'Superset with Run')
  expect(sent(update)).toEqual([[1, 1], [2, 1]])
  await pick('Options for Bench Press', 'Split from Run')
  expect(sent(update, 1)).toEqual([[1, null], [2, null]])
})

it('changes the order of the exercises on the page', async () => {
  const update = full()
  await show()
  await pick('More for this workout', 'Order of the exercises')
  await press('Move Run up')
  // The order is saved once, as the sheet closes.
  expect(update).not.toHaveBeenCalled()
  await press('Done')
  expect(sent(update)).toEqual([[2, null], [1, null]])
  expect(router.push).not.toHaveBeenCalled()
})

it('saves an exercise\'s rest from its menu, and does not print it on the page', async () => {
  const update = full()
  await show()
  expect(screen.queryByText(/^Rest \d/)).toBeNull()
  await pick('Options for Bench Press', 'Rest')
  await press('Increase rest')
  await press('Done')
  expect(update.mock.calls[0][1].exercises[0].rest_seconds).toBe(135)
  expect(screen.queryByText(/^Rest \d/)).toBeNull()
})

it('takes no weight while the account\'s unit is unknown', async () => {
  useSettingsStore.setState({ unitKnown: false, loaded: false } as never)
  await show()
  await press(/^Set 1, —/)
  expect(screen.queryByRole('button', { name: 'Increase weight' })).toBeNull()
  expect(updateSet).not.toHaveBeenCalled()
})

it('waits as the page\'s own shapes, not as the app starting again', async () => {
  jest.spyOn(client.workoutAPI, 'get').mockImplementation(() => new Promise(() => {}))
  await render(<WorkoutDetail />)
  expect(screen.getByTestId('workout-skeleton')).toBeTruthy()
})
