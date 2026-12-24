import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, editQueues, refreshServerInfo, useAuthStore, useBests, useServerStore, useSettingsStore } from './lyftr'
import { useUploadCounts } from './pendingUploads'
import { ProgramPage } from '../components/program/ProgramPage'
import { EditNotices } from '../components/train/EditNotices'

// Changes kept for a program or a finished workout, with the real sign-in store and the answers the
// real client gives.

const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (effect: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('react').useEffect(effect, [effect])
  },
  usePathname: () => '/programs/3',
}))
const mockInfo: { now: { program_edits: boolean } | null } = { now: { program_edits: true } }
jest.mock('./lyftr', () => ({ ...jest.requireActual('./lyftr'), useServerInfo: () => mockInfo.now, refreshServerInfo: jest.fn(async () => {}) }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const program = () => ({
  id: 3, name: 'PPL', notes: '', created_at: '', current_day_index: 0, done_day_ids: [],
  days: [{ id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [] }],
})
const answers = (status: number, data?: unknown) => ({ response: { status, data } })

beforeEach(async () => {
  await i18n.changeLanguage('en')
  editQueues.clear()
  await mockAsyncStorage.clear()
  mockInfo.now = { program_edits: true }
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true })
  useBests.setState({ bests: [], sync: async () => {} } as never)
  useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: async () => {}, sync: async () => {} } as never)
})
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks() })

const open = () => editQueues.open<unknown, { t: string; patch: object }>('program', 3, program())!
const rename = (name: string) => ({ t: 'info', patch: { name } })

it('keeps the changes of a session that has ended while the sign-out is still on its way', async () => {
  // The client says so at once; the store lets the user go only after its storage calls.
  const slow = mockAsyncStorage.removeItem as jest.Mock
  const real = slow.getMockImplementation()!
  slow.mockImplementation(async (...args: unknown[]) => { await new Promise((r) => setTimeout(r, 30)); return real(...args) })
  jest.spyOn(client.programAPI, 'updateInfo').mockImplementation(async () => {
    void useAuthStore.getState().logout()
    throw answers(401, { error: 'invalid token', code: 'UNAUTHORIZED' })
  })
  await editQueues.hydrated
  const queue = open()
  await act(async () => {
    queue.push(rename('A'))
    queue.push({ t: 'info', patch: { notes: 'B' } })
    await queue.settled()
    await new Promise((r) => setTimeout(r, 120))
  })
  slow.mockImplementation(real)
  useAuthStore.setState({ user: { id: 1 } as never, isAuthenticated: true })
  expect(queue.state()).toMatchObject({ pending: 2, failure: null })
})

it('sends no whole program from a page opened before the server has said what it takes', async () => {
  mockInfo.now = null
  jest.spyOn(client.programAPI, 'get').mockResolvedValue(program() as never)
  const put = jest.spyOn(client.programAPI, 'update')
  const patch = jest.spyOn(client.programAPI, 'updateInfo')
  await render(<ProgramPage id={3} />)
  await screen.findByText('PPL')
  await act(async () => { fireEvent.press(screen.getByLabelText('Rename PPL')) })
  await act(async () => { fireEvent.changeText(screen.getByLabelText('Program name'), 'Upper') })
  await act(async () => { fireEvent.press(screen.getByText('Done')) })
  expect(put).not.toHaveBeenCalled()
  expect(patch).not.toHaveBeenCalled()
})

it('shows a program deleted elsewhere as gone, not from the copy held', async () => {
  jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValue(new Error('Network Error'))
  await editQueues.hydrated
  await act(async () => { const q = open(); q.push(rename('A')); await q.settled() })
  jest.spyOn(client.programAPI, 'get').mockRejectedValue(answers(404, { error: 'program not found', code: 'PROGRAM_NOT_FOUND' }))
  await render(<ProgramPage id={3} />)
  expect(await screen.findByText("Couldn't load this program")).toBeTruthy()
  expect(screen.queryByText('A')).toBeNull()
  expect(editQueues.pending()).toBe(0)
})

it('counts a refusal met in the background, and Train leads to where it was made', async () => {
  jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValue(answers(422, { error: 'name is too long', code: 'INVALID' }))
  const counts = await renderHook(() => useUploadCounts())
  await editQueues.hydrated
  await act(async () => { const q = open(); q.push(rename('A')); await q.settled() })
  expect(counts.result.current.needsFix).toBe(1)
  await render(<EditNotices />)
  await act(async () => { fireEvent.press(screen.getByLabelText(/^PPL: a change was not saved, name is too long/)) })
  expect(mockPush).toHaveBeenCalledWith('/programs/3')
})

it('forgets what waited for a program deleted from a list', async () => {
  jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValue(new Error('Network Error'))
  await editQueues.hydrated
  await act(async () => { const q = open(); q.push(rename('A')); await q.settled() })
  client.api.defaults.adapter = async (config) => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config })
  await act(async () => { await client.programAPI.delete(3) })
  expect(editQueues.pending()).toBe(0)
  expect((await mockAsyncStorage.getItem('lyftr_edit_queue')) ?? '').not.toContain('PPL')
})

it('clears an account’s kept changes', async () => {
  jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValue(new Error('Network Error'))
  await editQueues.hydrated
  await act(async () => { const q = open(); q.push(rename('A')); await q.settled() })
  await act(async () => { await editQueues.removeForUser({ user_id: 1, server_url: useServerStore.getState().serverUrl }) })
  expect(editQueues.pending()).toBe(0)
})

// ---- what needs signal

const bench = { id: 1, name: 'Bench Press', muscle_group: 'chest', equipment: 'barbell', tracking_type: 'weight_reps' }
const full = () => ({
  ...program(),
  days: [{ ...program().days[0], exercises: [{ id: 11, exercise_id: 1, exercise: bench, rest_seconds: 120, superset_group: null, sets: [{ id: 1, set_number: 1, target_reps: 8, target_weight: 185 }] }] }],
})
const changed = () => ({ program_id: 3, name: 'PPL', notes: '', current_day_index: 0, done_day_ids: [], day_ids: [1, 2], days: [] })
const press = async (label: string | RegExp) => { await act(async () => { fireEvent.press(screen.getByLabelText(label)) }) }
const SIGNAL = 'That needs signal. Nothing was changed.'

const show = async (data = full()) => {
  const get = jest.spyOn(client.programAPI, 'get').mockResolvedValue(data as never)
  await setPounds()
  await render(<ProgramPage id={3} />)
  await screen.findByText('PPL')
  return get
}
const setPounds = async () => {
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, weight_unit: 'lbs' } } as never)
}
const remove = async () => {
  await press(/^Change Bench Press/)
  await press('Remove Bench Press')
}
const freeDay = async () => {
  await press('Push, day options')
  await act(async () => { fireEvent.press(screen.getByText('Make it a free day')) })
  await act(async () => { await new Promise((r) => setTimeout(r, 900)) })
}
const moreSets = async () => {
  await press(/^Change Bench Press/)
  await press(/^Increase sets/i)
  await act(async () => { fireEvent.press(screen.getByText('Done')) })
}

it.each([
  ['removing an exercise', remove],
  ['a free day', freeDay],
  ['another set', moreSets],
])('says %s needs signal and leaves the page as it was', async (_name, doIt) => {
  const get = await show()
  get.mockRejectedValue(new Error('Network Error'))
  const write = [jest.spyOn(client.programAPI, 'removeExercise'), jest.spyOn(client.programAPI, 'updateDay'), jest.spyOn(client.programAPI, 'updateExercise')]
  await doIt()
  expect(screen.getByText(SIGNAL)).toBeTruthy()
  expect(screen.getByText(/1 × 8 · 185 lb/)).toBeTruthy()
  write.forEach((w) => expect(w).not.toHaveBeenCalled())
  expect(editQueues.pending()).toBe(0)
})

it('is off while it could not tell, and on again once the program has been read', async () => {
  const get = await show()
  jest.spyOn(client.programAPI, 'removeExercise').mockImplementation(async () => {
    get.mockRejectedValue(new Error('Network Error'))
    throw new Error('Network Error')
  })
  const patch = jest.spyOn(client.programAPI, 'updateInfo').mockResolvedValue(changed() as never)
  await remove()
  expect(screen.getByText(/We could not tell whether that was saved. Checking/)).toBeTruthy()
  // A change now is not taken, and the page is seen to be off.
  await press('Rename PPL')
  expect(screen.queryByLabelText('Program name')).toBeNull()
  expect(patch).not.toHaveBeenCalled()
  get.mockResolvedValue(program() as never)
  await act(async () => { fireEvent.press(screen.getByText('Try again')) })
  expect(screen.getByText(/This is what is saved now/)).toBeTruthy()
  expect(screen.queryByLabelText(/^Change Bench Press/)).toBeNull()
})

it('makes two quick changes that need signal one after the other, dropping neither', async () => {
  const two = () => ({ ...full(), days: [{ ...full().days[0], exercises: [{ ...full().days[0].exercises[0], sets: [1, 2].map((n) => ({ id: n, set_number: n, target_reps: 8, target_weight: 100, suggested_reps: 8, suggested_weight: 100 + n })) }] }] })
  await show(two())
  const releases: (() => void)[] = []
  const resolve = jest.spyOn(client.programAPI, 'resolveSuggestions').mockImplementation(() => new Promise((done) => { releases.push(() => done(two() as never)) }))
  await act(async () => { fireEvent.press(screen.getByText('See each one')) })
  await press('Use 101 lb × 8 for Bench Press')
  await press('Use 102 lb × 8 for Bench Press')
  expect(resolve).toHaveBeenCalledTimes(1)
  await act(async () => { releases[0]() })
  expect(resolve.mock.calls.map((c) => c[1].accept)).toEqual([[1], [2]])
  await act(async () => { releases[1]() })
})

// ---- the fourth review

const retype = async (name: string) => {
  await press(/^Rename /)
  await act(async () => { fireEvent.changeText(screen.getByLabelText('Program name'), name) })
  await act(async () => { fireEvent.press(screen.getByText('Done')) })
}

it('asks the server again for what it takes when a change is made after it was missed', async () => {
  mockInfo.now = null
  const ask = jest.mocked(refreshServerInfo).mockImplementation(async () => { mockInfo.now = { program_edits: true } })
  const patch = jest.spyOn(client.programAPI, 'updateInfo').mockResolvedValue(changed() as never)
  await show()
  await retype('Upper')
  expect(ask).toHaveBeenCalled()
  expect(patch).toHaveBeenCalledWith(3, { name: 'Upper' })
})

it('lets a field wait after a start without signal, from what the server last said', async () => {
  await mockAsyncStorage.setItem('lyftr_edit_parts', JSON.stringify({ '': { program_edits: true } }))
  mockInfo.now = null
  jest.spyOn(client.programAPI, 'updateInfo').mockRejectedValue(new Error('Network Error'))
  await show()
  await retype('Upper')
  expect(editQueues.pending()).toBe(1)
  expect(screen.queryByText(SIGNAL)).toBeNull()
})

it('tells how a change ended after the page it was made on has gone', async () => {
  await show()
  let fail!: () => void
  jest.spyOn(client.programAPI, 'removeExercise').mockImplementation(() => new Promise((_done, no) => { fail = () => no(answers(422, { error: 'too late', code: 'INVALID' })) }) as never)
  await remove()
  await screen.unmount()
  await act(async () => { fail() })
  await render(<EditNotices />)
  expect(screen.getByLabelText(/^PPL: a change was not saved, too late/)).toBeTruthy()
})

it('dims the page only when a change takes long, and closes its menu at once', async () => {
  jest.useFakeTimers()
  await show()
  jest.spyOn(client.programAPI, 'removeExercise').mockReturnValue(new Promise(() => {}) as never)
  await remove()
  await act(async () => { jest.advanceTimersByTime(100) })
  expect(screen.queryByText('Saving…')).toBeNull()
  expect(screen.getByLabelText('Program options').props.accessibilityState).toMatchObject({ disabled: true })
  await act(async () => { jest.advanceTimersByTime(300) })
  expect(screen.getByText('Saving…')).toBeTruthy()
  jest.useRealTimers()
})
