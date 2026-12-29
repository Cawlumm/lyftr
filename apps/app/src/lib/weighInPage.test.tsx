import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { daysAgoStr, i18n, todayStr, type WeightOutboxEntry } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useServerStore, useSettingsStore } from './lyftr'
import Weight from '../../app/(tabs)/weight/index'
import WeighInRoute from '../../app/(tabs)/weight/[id]'
import { QuickWeighInSheet } from '../components/dashboard/QuickWeighInSheet'

let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => { const { Text } = require('react-native'); return <Text>{href}</Text> },
  router: { setParams: jest.fn(), push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
  useFocusEffect: (effect: () => void) => { require('react').useEffect(effect, [effect]) },
  useNavigation: () => ({ getParent: () => undefined }),
  usePathname: () => '/weight',
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const today = todayStr()
const held = { id: 7, weight: 200, logged_at: '2026-04-25T10:00:00Z', logged_on: '2026-04-25' }
const waiting = (id: string, day: string, weight: number, state = 'pending') => ({
  kind: 'weight.log', client_id: id, user_id: 7, server_url: '', attempts: 1, state, queued_at: `${day}T07:00:00.000Z`,
  payload: { weight, notes: '', logged_at: `${day}T07:00:00.000Z`, logged_on: day, client_id: id },
}) as WeightOutboxEntry

beforeEach(async () => {
  mockParams = {}
  await i18n.changeLanguage('en')
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  useServerStore.setState({ serverUrl: '' })
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, settings: { ...s.settings, weight_unit: 'lbs' }, fetch: async () => {} }))
  useLogOutbox.setState({ entries: [] })
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([held] as never)
})
afterEach(() => jest.restoreAllMocks())

it('stands on today\'s waiting weigh-in, not the older one first in the queue', async () => {
  useLogOutbox.setState({ entries: [waiting('a', '2026-05-01', 181), waiting('b', today, 183)] })
  await render(<Weight />)
  await act(async () => {})
  // Weighed today already: the button offers another, never "Log" over the first without asking.
  expect(screen.getByRole('button', { name: 'Weigh in again' })).toBeTruthy()
})

it('putting a refused weigh-in right can be cancelled, and ends when the entry goes', async () => {
  useLogOutbox.setState({ entries: [waiting('r', '2026-05-01', 181, 'rejected')] })
  await render(<Weight />)
  await act(async () => {})
  const startRetry = async () => {
    await fireEvent.press(screen.getByRole('button', { name: /, Not accepted$/ }))
    await fireEvent.press(await screen.findByText('Edit and retry'))
    await act(async () => { await new Promise((r) => setTimeout(r, 900)) })
  }
  await startRetry()
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('button', { name: 'Edit and retry' })).toBeNull()
  await startRetry()
  expect(screen.getByRole('button', { name: 'Edit and retry' })).toBeTruthy()
  await act(async () => { useLogOutbox.setState({ entries: [] }) })
  expect(screen.queryByRole('button', { name: 'Edit and retry' })).toBeNull()
})

// The server holds one weigh-in a day: there is no "both".
it('a second weigh-in of a day: the first can be kept, and then nothing is saved', async () => {
  const save = jest.spyOn(client.weightAPI, 'log')
  const close = jest.fn()
  const first = { id: 3, weight: 180, logged_at: new Date().toISOString(), logged_on: today }
  await render(<QuickWeighInSheet open lastValue={180} lastLog={first as never} onClose={close} onSuccess={jest.fn()} onQueued={jest.fn()} />)
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
  expect(screen.queryByRole('button', { name: 'Keep both' })).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: 'Keep the first one' }))
  expect(close).toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  expect(useLogOutbox.getState().entries).toHaveLength(0)
})

it('a last weigh-in that arrives late leaves what was typed', async () => {
  const sheet = (lastLog?: never) => <QuickWeighInSheet open lastValue={lastLog ? 180 : null} lastLog={lastLog} onClose={jest.fn()} onSuccess={jest.fn()} onQueued={jest.fn()} />
  const view = await render(sheet())
  for (const key of ['1', '7', '2']) await fireEvent.press(screen.getByRole('button', { name: key }))
  await view.rerender(sheet({ id: 3, weight: 180, logged_at: '2026-04-25T10:00:00Z', logged_on: '2026-04-25' } as never))
  expect(screen.getByLabelText('weight, lb').props.accessibilityValue.text).toBe('172')
})

it('the page keeps a number being typed when the last weigh-in changes', async () => {
  await render(<Weight />)
  await act(async () => {})
  await fireEvent.press(screen.getByLabelText(/^weight, .*Type it$/))
  for (const key of ['1', '7', '2']) await fireEvent.press(screen.getByRole('button', { name: key }))
  await act(async () => { useLogOutbox.setState({ entries: [waiting('n', today, 183)] }) })
  expect(screen.getByLabelText('weight, lb').props.accessibilityValue.text).toBe('172')
})

it('names the figure at the end of the line as the average it is', async () => {
  const at = (ago: number, weight: number) => ({ id: ago + 1, weight, logged_at: `${daysAgoStr(ago)}T08:00:00Z`, logged_on: daysAgoStr(ago) })
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([at(0, 180), at(1, 182)] as never)
  await render(<Weight />)
  await act(async () => {})
  await fireEvent(screen.getByTestId('weight-hill'), 'layout', { nativeEvent: { layout: { width: 350, height: 168 } } })
  expect(screen.getByText('7-day average 181.0')).toBeTruthy()
})

it('says 3 mo on a narrow phone, where 3 months is cut off', async () => {
  const size = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1 })
  const at = (ago: number) => ({ id: ago + 1, weight: 180, logged_at: `${daysAgoStr(ago)}T08:00:00Z`, logged_on: daysAgoStr(ago) })
  jest.spyOn(client.weightAPI, 'list').mockResolvedValue([at(0), at(1)] as never)
  await render(<Weight />)
  await act(async () => {})
  expect(screen.getByRole('button', { name: '3 mo' })).toBeTruthy()
  size.mockRestore()
})

it('a link to a weigh-in opens its sheet over the list, and removing it can be undone', async () => {
  mockParams = { id: '7' }
  const route = await render(<WeighInRoute />)
  expect(screen.getByText('/weight?entry=7')).toBeTruthy()
  await route.unmount()
  mockParams = { entry: '7' }
  jest.spyOn(client.weightAPI, 'get').mockResolvedValue(held as never)
  const remove = jest.spyOn(client.weightAPI, 'delete').mockResolvedValue(undefined as never)
  await render(<Weight />)
  await fireEvent.press(await screen.findByRole('button', { name: /^Remove 200/ }))
  expect(remove).toHaveBeenCalledWith(7)
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy()
})

it('a linked weigh-in that did not come can be asked for again; one that is gone says so', async () => {
  mockParams = { entry: '7' }
  const get = jest.spyOn(client.weightAPI, 'get').mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce({ response: { status: 404 } })
  await render(<Weight />)
  await fireEvent.press(await screen.findByRole('button', { name: /try again/i }))
  expect(await screen.findByText('That entry no longer exists.')).toBeTruthy()
  expect(get).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: /try again/i })).toBeNull()
})

it.each(['abc', '0', '-1', '1.5'])('a linked weigh-in with the bad id %s is gone without asking the server', async (id) => {
  mockParams = { entry: id }
  const get = jest.spyOn(client.weightAPI, 'get').mockRejectedValue({ response: { status: 400 } })
  await render(<Weight />)
  expect(await screen.findByText('That entry no longer exists.')).toBeTruthy()
  expect(get).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /try again/i })).toBeNull()
})

const none = () => jest.spyOn(client.weightAPI, 'list').mockRejectedValue(new Error('down'))

it('with nothing loaded shows the one notice: no empty scale, no "Log 0.0 lb"', async () => {
  none()
  await render(<Weight />)
  await act(async () => {})
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  expect(screen.queryByLabelText('weight, lb')).toBeNull()
  expect(screen.queryByRole('button', { name: /^Log / })).toBeNull()
  // A number can still be typed and kept.
  expect(screen.getByRole('button', { name: 'Enter my weight' })).toBeTruthy()
})

it('with nothing loaded and no known unit offers no logging', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: true })
  none()
  await render(<Weight />)
  await act(async () => {})
  expect(screen.queryByRole('button', { name: 'Enter my weight' })).toBeNull()
  expect(screen.queryByText('You can still log.')).toBeNull()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
})
