import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, editQueues, useAuthStore, useBests, useSettingsStore, useWorkoutSession } from './lyftr'
import { ProgramPage, UNDO_MS } from '../components/program/ProgramPage'
import { OFFER_UNDO_MS } from '../components/train/useOffer'

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }
jest.mock('expo-router', () => ({
  get router() { return mockRouter },
  useFocusEffect: (effect: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('react').useEffect(effect, [effect])
  },
  usePathname: () => '/programs/3',
}))
const mockInfo = { program_edits: true }
jest.mock('./lyftr', () => ({ ...jest.requireActual('./lyftr'), useServerInfo: () => mockInfo }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const bench = { id: 1, name: 'Barbell Bench Press', muscle_group: 'chest', equipment: 'barbell', tracking_type: 'weight_reps' }
const sets = (extra = {}) => [1, 2].map((n) => ({ id: n, set_number: n, target_reps: 8, target_weight: 185, ...extra }))
const program = (extra = {}) => ({
  id: 3, name: 'PPL', notes: '', created_at: '2026-04-25T10:00:00Z', current_day_index: 0, done_day_ids: [],
  days: [
    { id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [{ id: 11, exercise_id: 1, exercise: bench, rest_seconds: 120, superset_group: null, sets: sets(extra) }] },
    { id: 2, order_index: 1, is_rest_day: true, name: '', exercises: [] },
  ],
})
const change = () => ({ program_id: 3, name: 'PPL', notes: '', current_day_index: 0, done_day_ids: [], day_ids: [1, 2], days: [] })

beforeEach(async () => {
  await i18n.changeLanguage('en')
  editQueues.clear()
  useWorkoutSession.setState({ session: null })
  useAuthStore.setState({ user: { id: 1 } as never })
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: async () => {}, settings: { ...useSettingsStore.getState().settings, weight_unit: 'lbs' } } as never)
  useBests.setState({ bests: [], sync: async () => {} } as never)
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); jest.clearAllMocks() })

const open = async (data = program()) => {
  jest.spyOn(client.programAPI, 'get').mockResolvedValue(data as never)
  await render(<ProgramPage id={3} />)
  await screen.findByText('PPL')
}
const press = async (label: string | RegExp) => {
  await act(async () => { fireEvent.press(screen.getByLabelText(label)) })
}
const pressText = async (text: string) => {
  await act(async () => { fireEvent.press(screen.getByText(text)) })
}

it('takes a heavier weight for every set in three taps and sends only what changed', async () => {
  const patch = jest.spyOn(client.programAPI, 'updateExercise').mockResolvedValue(change() as never)
  await open()
  expect(screen.getByText('2 × 8 · 185 lb')).toBeTruthy()
  await press(/^Change Barbell Bench Press/)
  await press(/^Increase weight/i)
  await pressText('Done')
  // Each set by its own id, the others named by id alone so they keep what they hold.
  expect(patch.mock.calls.map((c) => c[3])).toEqual([{ sets: [{ id: 1, target_weight: 190 }, { id: 2, target_weight: 190 }] }])
})

it('removes an exercise at once and Undo restores it on the server', async () => {
  const remove = jest.spyOn(client.programAPI, 'removeExercise').mockResolvedValue({ ...change(), days: [{ ...program().days[0], exercises: [] }] } as never)
  const restore = jest.spyOn(client.programAPI, 'restoreExercise').mockResolvedValue({ ...change(), days: [program().days[0]] } as never)
  await open()
  await press(/^Change Barbell Bench Press/)
  await press('Remove Barbell Bench Press')
  expect(remove).toHaveBeenCalledWith(3, 1, 11)
  expect(screen.queryByText('2 × 8 · 185 lb')).toBeNull()
  await pressText('Undo')
  expect(restore).toHaveBeenCalledWith(3, 1, 11)
  expect(screen.getByText('2 × 8 · 185 lb')).toBeTruthy()
  expect(UNDO_MS).toBe(6000)
})

it('says so when changes wait for signal, and keeps the new name on screen', async () => {
  jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValue(new Error('offline'))
  await open()
  await press('Rename PPL')
  await act(async () => { fireEvent.changeText(screen.getByLabelText('Program name'), 'Upper') })
  await pressText('Done')
  expect(screen.getByText(/names and notes wait on this phone/)).toBeTruthy()
  expect(screen.getByLabelText('Rename Upper')).toBeTruthy()
})

it('holds the new weights while Undo stands, then takes them', async () => {
  const resolve = jest.spyOn(client.programAPI, 'resolveSuggestions').mockResolvedValue(program() as never)
  await open(program({ suggested_reps: 8, suggested_weight: 190 }))
  jest.useFakeTimers()
  await pressText('Use')
  expect(screen.getByText('2 × 8 · 190 lb')).toBeTruthy()
  expect(resolve).not.toHaveBeenCalled()
  await pressText('Undo')
  expect(screen.getByText('2 × 8 · 185 lb')).toBeTruthy()
  await pressText('Use')
  await act(async () => { jest.advanceTimersByTime(OFFER_UNDO_MS) })
  expect(resolve).toHaveBeenCalledWith(3, { accept: [1, 2], dismiss: [] })
})

it('adds a rest day and starts the picked day in one tap', async () => {
  const add = jest.spyOn(client.programAPI, 'addDay').mockResolvedValue(change() as never)
  await open()
  await pressText('Start Push')
  expect(useWorkoutSession.getState().session?.program_day_id).toBe(1)
  await press('Program options')
  jest.useFakeTimers()
  await pressText('Add a day')
  await act(async () => { jest.runAllTimers() })
  await pressText('Rest day')
  await act(async () => { jest.runAllTimers() })
  expect(add).toHaveBeenCalledWith(3, expect.objectContaining({ is_rest_day: true, position: 2 }))
})

it('asks the unit before a weight is changed when it is not known', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  await open()
  expect(screen.queryByText(/185 lb/)).toBeNull()
  await press(/^Change Barbell Bench Press/)
  expect(screen.queryByLabelText(/^Increase weight/i)).toBeNull()
})

it('a long day name is not written on the Start button', async () => {
  const long = program()
  long.days[0].name = 'Upper body strength and arms'
  await open(long)
  expect(screen.getByRole('button', { name: 'Start workout' })).toBeTruthy()
})
