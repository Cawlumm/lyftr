import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type EditSet } from '@lyftr/shared'
import { client, editQueues, flushOutbox, useAuthStore, useBests, useLogOutbox, useSettingsStore, useWorkoutOutbox } from './lyftr'
import { useUploadCounts } from './pendingUploads'
import { ProgramPage } from '../components/program/ProgramPage'
import { SuggestSheet } from '../components/program/SuggestSheet'
import { SetSheet } from '../components/workouts/finished/SetSheet'
import { SetDisc } from '../components/workouts/finished/SetDisc'
import { ProgramDaySheet } from '../components/workouts/finished/ProgramDaySheet'
import { OFFER_UNDO_MS, useOffer } from '../components/train/useOffer'

// Saving of programs and finished workouts: what the review of 5be37f4 found.

const mockFocus: (() => void)[] = []
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (effect: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('react').useEffect(() => { mockFocus.push(effect); return effect() }, [effect])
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

const bench = { id: 1, name: 'Bench Press', muscle_group: 'chest', equipment: 'barbell', tracking_type: 'weight_reps' }
const program = (target = 185, extra = {}) => ({
  id: 3, name: 'PPL', notes: '', created_at: '', current_day_index: 0, done_day_ids: [],
  days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [{ id: 11, exercise_id: 1, exercise: bench, rest_seconds: 120, superset_group: null, sets: [1, 2].map((n) => ({ id: n, set_number: n, target_reps: 8, target_weight: target, ...extra })) }] }],
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  editQueues.clear()
  mockFocus.length = 0
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true })
  useBests.setState({ bests: [], sync: async () => {} } as never)
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: async () => {}, sync: async () => {}, settings: { ...useSettingsStore.getState().settings, weight_unit: 'lbs' } } as never)
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks() })

it('reads the program again when the page is come back to, so new weights are there', async () => {
  const get = jest.spyOn(client.programAPI, 'get').mockResolvedValue(program() as never)
  await render(<ProgramPage id={3} />)
  await screen.findByText('2 × 8 · 185 lb')
  get.mockResolvedValue(program(190) as never)
  await act(async () => { mockFocus.forEach((f) => f()) })
  expect(screen.getByText('2 × 8 · 190 lb')).toBeTruthy()
})

it('counts changes not yet sent at sign-out, and the outbox flush sends them', async () => {
  jest.spyOn(client.programAPI, 'get').mockResolvedValue(program() as never)
  const patch = jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ program_id: 3, name: 'Upper', notes: '', current_day_index: 0, done_day_ids: [], day_ids: [1], days: [] })
  jest.spyOn(useWorkoutOutbox.getState(), 'flush').mockResolvedValue({ sent: 0, rejected: 0, stopped: null })
  jest.spyOn(useLogOutbox.getState(), 'flush').mockResolvedValue({ sent: 0, rejected: 0, stopped: null })
  const counts = await renderHook(() => useUploadCounts())
  await editQueues.hydrated
  const queue = editQueues.open('program', 3, { ...program(), days: [] })!
  await act(async () => { queue.push({ t: 'info', patch: { name: 'Upper' } } as never); await queue.settled() })
  expect(counts.result.current.waiting).toBe(1)
  expect(await mockAsyncStorage.getItem('lyftr_edit_queue')).toContain('Upper')
  await act(async () => { await flushOutbox() })
  expect(patch).toHaveBeenCalledTimes(2)
  expect(counts.result.current.waiting).toBe(0)
})

const set: EditSet = { key: 's', id: 4, set_number: 1, reps: 5, weight: 220.462 } as never

it('answering kg in a set sheet shows the weight in kg and keeps what is typed', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  const change = jest.fn()
  await render(<SetSheet target={{ exercise: { key: 'e', exercise: bench, exercise_id: 1, sets: [set] } as never, set, number: 1 }} onClose={jest.fn()} onChange={change} onAdd={jest.fn()} onRemove={jest.fn()} />)
  // The account turns out to be in kg while the sheet is up.
  await act(async () => { useSettingsStore.setState((s) => ({ loadFailed: false, settings: { ...s.settings, weight_unit: 'kg' } })) })
  expect(screen.getByLabelText('weight, 100 kg. Type it')).toBeTruthy()
  await act(async () => { fireEvent.press(screen.getByLabelText(/^Increase weight/i)) })
  await act(async () => { fireEvent.press(screen.getByText('Done')) })
  expect(change.mock.calls[0][0].weight).toBeCloseTo(102.5 * 2.20462, 1)
})

it('draws a finished set by what it holds, not by the exercise’s type now', async () => {
  await render(<SetDisc set={{ ...set, weight: 0, reps: 0, duration: 60 } as never} type="weight_reps" unit="lb" number={1} best={false} onPress={jest.fn()} />)
  expect(screen.getByRole('button', { name: /1:00/ })).toBeTruthy()
  expect(screen.queryByText(/reps/)).toBeNull()
})

it('lists each different suggested weight on its own line', async () => {
  const doc = program(100, {}) as never as Parameters<typeof SuggestSheet>[0]['program']
  doc.days[0].exercises[0] = { ...doc.days[0].exercises[0], key: 'r', sets: [
    { key: 'a', id: 1, set_number: 1, target_reps: 8, target_weight: 100, suggested_reps: 8, suggested_weight: 105 },
    { key: 'b', id: 2, set_number: 2, target_reps: 8, target_weight: 100, suggested_reps: 8, suggested_weight: 110 },
  ] } as never
  const change = jest.fn()
  await render(<SuggestSheet open program={doc} unit="lbs" onClose={jest.fn()} onChange={change} />)
  expect(screen.getByText('105 lb × 8')).toBeTruthy()
  expect(screen.getByText('110 lb × 8')).toBeTruthy()
  await act(async () => { fireEvent.press(screen.getByLabelText('Use 110 lb × 8 for Bench Press')) })
  expect(change).toHaveBeenCalledWith({ t: 'resolve', accept: ['b'], dismiss: [] })
})

it('says an offer is sent once its save is out, so no Undo is offered over it', async () => {
  jest.useFakeTimers()
  jest.spyOn(client.programAPI, 'resolveSuggestions').mockReturnValue(new Promise(() => {}) as never)
  const { result } = await renderHook(() => useOffer(() => {}))
  await act(async () => { result.current.put({ programId: 3, dayId: 1, setIds: [1], lifts: 1 }) })
  expect(result.current.taken?.sent).toBeFalsy()
  await act(async () => { jest.advanceTimersByTime(OFFER_UNDO_MS) })
  expect(result.current.taken?.sent).toBe(true)
})

it('makes one program day however often it is pressed after a lost answer', async () => {
  jest.spyOn(client.programAPI, 'list').mockResolvedValue([program()] as never)
  const add = jest.spyOn(client.programAPI, 'addDay').mockRejectedValueOnce(new Error('offline'))
    // The id was used by the answer that was lost: nothing is added, and no day is named.
    .mockResolvedValue({ days: [] } as never)
  jest.spyOn(client.programAPI, 'get').mockImplementation(async () => ({ ...program(), days: [{ id: 7, client_id: add.mock.calls[0][1].client_id }] }) as never)
  const fill = jest.spyOn(client.programAPI, 'addExercises').mockResolvedValue({ days: [] } as never)
  const added = jest.fn()
  const workout = { id: 1, name: 'Pull', exercises: [{ key: 'e', exercise_id: 1, exercise: bench, sets: [set] }] }
  await render(<ProgramDaySheet open workout={workout as never} onClose={jest.fn()} onAdded={added} />)
  await act(async () => { fireEvent.press(await screen.findByText('PPL')) })
  await act(async () => { fireEvent.press(screen.getByText('PPL')) })
  expect(add.mock.calls[1][1].client_id).toBe(add.mock.calls[0][1].client_id)
  expect(fill).toHaveBeenCalledWith(3, 7, expect.anything())
  expect(added).toHaveBeenCalledWith(expect.objectContaining({ dayId: 7 }))
})
