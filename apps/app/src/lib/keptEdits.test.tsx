import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, editQueues, useAuthStore, useBests, useSettingsStore } from './lyftr'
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
jest.mock('./lyftr', () => ({ ...jest.requireActual('./lyftr'), useServerInfo: () => mockInfo.now }))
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

const open = () => editQueues.open<unknown, unknown>('program', 3, program(), true)!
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
    queue.push(rename('B'))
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
  await act(async () => { await editQueues.removeForUser(1) })
  expect(editQueues.pending()).toBe(0)
})
