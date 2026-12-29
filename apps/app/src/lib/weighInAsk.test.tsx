// A day holds one weigh-in: saving onto a taken day replaces what it holds, so every way of
// saving one asks first, also for a day that is not on screen.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { apiErrorMessage, daysAgoStr, i18n, todayStr, type WeightLog, type WeightOutboxEntry } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useServerStore, useSettingsStore } from './lyftr'
import Weight from '../../app/(tabs)/weight/index'
import { QuickWeighInSheet } from '../components/dashboard/QuickWeighInSheet'
import { WeighInEditSheet } from '../components/weight/WeighInEditSheet'

jest.mock('expo-router', () => ({
  router: { setParams: jest.fn(), push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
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
// The system's date picker, stood in for: one press picks `mockPick`.
let mockPick = ''
jest.mock('../components/ui/DateInput', () => ({
  DateInput: ({ onChange }: { onChange: (day: string) => void }) => {
    const { Text } = require('react-native')
    return <Text onPress={() => onChange(mockPick)}>pick the day</Text>
  },
}))

const today = todayStr()
const older = daysAgoStr(3)
const taken = daysAgoStr(9)
const log = (id: number, day: string, weight: number): WeightLog => ({ id, weight, logged_on: day, logged_at: `${day}T12:00:00.000Z` }) as WeightLog
const waiting = (day: string, weight: number, state = 'pending') => ({
  kind: 'weight.log', client_id: `w-${day}`, user_id: 7, server_url: '', attempts: 1, state, queued_at: `${day}T07:00:00.000Z`,
  payload: { weight, notes: '', logged_at: `${day}T07:00:00.000Z`, logged_on: day, client_id: `w-${day}` },
}) as WeightOutboxEntry

/** What the server holds: the list answers a day's read from it. */
let server: WeightLog[] = []
let save: jest.SpyInstance
let update: jest.SpyInstance
const list = () => jest.spyOn(client.weightAPI, 'list').mockImplementation((async (q?: { from?: string; to?: string }) =>
  server.filter((l) => (!q?.from || l.logged_on >= q.from) && (!q?.to || l.logged_on <= q.to))) as never)

beforeEach(async () => {
  mockPick = ''
  server = []
  await i18n.changeLanguage('en')
  useAuthStore.setState({ user: { id: 7 } as never, isAuthenticated: true })
  useServerStore.setState({ serverUrl: '' })
  useSettingsStore.setState((s) => ({ loaded: true, loadFailed: false, settings: { ...s.settings, weight_unit: 'lbs' }, fetch: async () => {} }))
  await mockAsyncStorage.clear()
  useLogOutbox.setState({ entries: [] })
  list()
  save = jest.spyOn(client.weightAPI, 'log').mockImplementation((async (data: object) => ({ id: 99, ...data })) as never)
  update = jest.spyOn(client.weightAPI, 'update').mockImplementation((async (id: number, data: object) => ({ id, ...data })) as never)
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks() })

const settle = () => act(async () => { await new Promise((next) => setTimeout(next, 0)) })
const press = async (name: string) => { await fireEvent.press(screen.getByRole('button', { name })); await settle() }
const text = async (words: string) => { await fireEvent.press(screen.getByText(words)); await settle() }

const quick = async (lastLog?: WeightLog) => {
  const view = { close: jest.fn(), saved: jest.fn(), queued: jest.fn() }
  await render(<QuickWeighInSheet open lastValue={180} lastLog={lastLog} onClose={view.close} onSuccess={view.saved} onQueued={view.queued} />)
  await settle()
  return view
}
const backDate = async (day: string) => {
  mockPick = day
  await fireEvent.press(screen.getByRole('button', { name: /^Today,/ }))
  await text('pick the day')
}

describe('the quick weigh-in', () => {
  it('asks for a taken day that is not on screen, and saves only when told to', async () => {
    server = [log(4, taken, 190)]
    await quick(log(5, older, 180))
    await backDate(taken)
    await press('Save')
    expect(screen.getByText('That day already has a weigh-in')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    await press('Use the new one')
    expect(update).toHaveBeenCalledWith(4, expect.objectContaining({ weight: 180 }))
  })

  it('asks when the server holds today and the screen does not know it', async () => {
    server = [log(6, today, 190)]
    await quick(log(5, older, 180))
    await press('Save')
    expect(screen.getByText('You already did today')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('saves straight away onto a free day', async () => {
    await quick(log(5, older, 180))
    await press('Save')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('asks for a day whose weigh-in still waits on the phone, without the server', async () => {
    jest.spyOn(client.weightAPI, 'list').mockRejectedValue(new Error('down'))
    useLogOutbox.setState({ entries: [waiting(taken, 190)] })
    await quick()
    await backDate(taken)
    await press('Save')
    expect(screen.getByText('That day already has a weigh-in')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  const offline = () => {
    jest.spyOn(client.weightAPI, 'list').mockRejectedValue(new Error('down'))
    save.mockRejectedValue(new Error('down'))
  }

  // A basement gym: today stays one press.
  it('with no answer, logs today in one press', async () => {
    offline()
    const view = await quick(log(5, older, 180))
    await press('Save')
    expect(screen.queryByText('Could not check that day')).toBeNull()
    expect(useLogOutbox.getState().entries).toMatchObject([{ state: 'pending', payload: { weight: 180, logged_on: today } }])
    expect(view.queued).toHaveBeenCalled()
  })

  it('with no answer, still asks when the phone knows today is taken', async () => {
    offline()
    useLogOutbox.setState({ entries: [waiting(today, 190)] })
    await quick()
    await press('Save')
    expect(screen.getByText('You already did today')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('does not wait more than two seconds for the look', async () => {
    jest.spyOn(client.weightAPI, 'list').mockImplementation(() => new Promise(() => {}) as never)
    await quick(log(5, older, 180))
    jest.useFakeTimers()
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    await act(async () => { await jest.advanceTimersByTimeAsync(1900) })
    expect(save).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(200) })
    expect(save).toHaveBeenCalledTimes(1)
    jest.useRealTimers()
  })

  it('with no answer, says so for another day and saves only when told to', async () => {
    offline()
    const view = await quick(log(5, older, 180))
    await backDate(taken)
    await press('Save')
    expect(screen.getByText('Could not check that day')).toBeTruthy()
    expect(useLogOutbox.getState().entries).toHaveLength(0)
    await press('Save anyway')
    expect(useLogOutbox.getState().entries).toMatchObject([{ state: 'pending', payload: { weight: 180, logged_on: taken } }])
    expect(view.queued).toHaveBeenCalled()
  })

  const back = async (title: string) => { await fireEvent(screen.getByText(title), 'requestClose'); await settle() }

  it('back on "already" keeps the first and closes', async () => {
    server = [log(6, today, 190)]
    const view = await quick(log(5, older, 180))
    await press('Save')
    await back('You already did today')
    expect(view.close).toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('back on "could not check" saves nothing', async () => {
    offline()
    const view = await quick(log(5, older, 180))
    await backDate(taken)
    await press('Save')
    await back('Could not check that day')
    expect(view.close).toHaveBeenCalled()
    expect(useLogOutbox.getState().entries).toHaveLength(0)
  })

  it('with no answer, Cancel saves nothing and leaves the sheet', async () => {
    offline()
    const view = await quick(log(5, older, 180))
    await backDate(taken)
    await press('Save')
    await press('Cancel')
    expect(save).not.toHaveBeenCalled()
    expect(view.close).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
  })
})

describe('a weigh-in moved to another day', () => {
  const edit = async () => {
    const view = { close: jest.fn(), saved: jest.fn() }
    await render(<WeighInEditSheet log={log(5, older, 180)} recent={[]} onClose={view.close} onSaved={view.saved} onRemoved={jest.fn()} />)
    await settle()
    mockPick = taken
    await fireEvent.press(screen.getByText(new RegExp(String(Number(older.slice(8))))))
    await text('pick the day')
    return view
  }

  it('asks before it takes the place of another; keeping the first changes nothing', async () => {
    server = [log(4, taken, 190)]
    const view = await edit()
    await press('Done')
    expect(screen.getByText('That day already has a weigh-in')).toBeTruthy()
    expect(update).not.toHaveBeenCalled()
    await press('Keep the first one')
    expect(update).not.toHaveBeenCalled()
    expect(view.close).toHaveBeenCalled()
  })

  it('back on the question closes like keeping the first, and does not ask again', async () => {
    server = [log(4, taken, 190)]
    const view = await edit()
    await press('Done')
    const looks = jest.mocked(client.weightAPI.list).mock.calls.length
    await fireEvent(screen.getByText('That day already has a weigh-in'), 'requestClose')
    await settle()
    expect(view.close).toHaveBeenCalled()
    expect(jest.mocked(client.weightAPI.list).mock.calls).toHaveLength(looks)
    expect(update).not.toHaveBeenCalled()
  })

  it('waits longer than a press does before giving up on the day', async () => {
    let answer: (rows: WeightLog[]) => void = () => {}
    const view = await edit()
    jest.spyOn(client.weightAPI, 'list').mockImplementation(() => new Promise((done) => { answer = done }) as never)
    jest.useFakeTimers()
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }))
    await act(async () => { await jest.advanceTimersByTimeAsync(5000) })
    expect(screen.queryByText(apiErrorMessage(new Error('timeout'), i18n.t('common.saveFailed')))).toBeNull()
    jest.useRealTimers()
    await act(async () => { answer([]) })
    await settle()
    expect(update).toHaveBeenCalledTimes(1)
    expect(view.close).toHaveBeenCalled()
  })

  it('moves when told to, and a waiting one for that day does not come after it', async () => {
    useLogOutbox.setState({ entries: [waiting(taken, 190)] })
    const view = await edit()
    await press('Done')
    expect(update).not.toHaveBeenCalled()
    await press('Use the new one')
    expect(update).toHaveBeenCalledWith(5, expect.objectContaining({ weight: 180 }))
    expect(useLogOutbox.getState().entries).toHaveLength(0)
    expect(view.saved).toHaveBeenCalled()
  })

  it('moves at once onto a free day', async () => {
    await edit()
    await press('Done')
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('is not moved when the day cannot be checked', async () => {
    jest.spyOn(client.weightAPI, 'list').mockRejectedValue(new Error('down'))
    const view = await edit()
    await press('Done')
    expect(update).not.toHaveBeenCalled()
    expect(view.close).not.toHaveBeenCalled()
    expect(screen.getByText(apiErrorMessage(new Error('down'), i18n.t('common.saveFailed')))).toBeTruthy()
  })
})

describe('the weight page', () => {
  it('asks before Log takes the place of a weigh-in made elsewhere since the page was read', async () => {
    server = [log(5, older, 180)]
    await render(<Weight />)
    await settle()
    server = [log(6, today, 190), ...server]
    await press('Log 180.0 lb')
    expect(screen.getByText('You already did today')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  const removeToday = async () => {
    jest.spyOn(client.weightAPI, 'delete').mockImplementation((async (id: number) => { server = server.filter((l) => l.id !== id) }) as never)
    server = [log(6, today, 190), log(5, older, 180)]
    await render(<Weight />)
    await settle()
    await fireEvent.press(screen.getByRole('button', { name: /^190\.0 lb, [A-Z]/ }))
    await press('Remove 190.0 lb')
    await act(async () => { await new Promise((r) => setTimeout(r, 900)) })
  }

  it('asks when Undo would take the place of a weigh-in made since', async () => {
    await removeToday()
    server = [log(8, today, 185), ...server]
    await press('Undo')
    expect(screen.getByText('You already did today')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('keeps an Undo pressed while Log is saving, and then asks about it', async () => {
    let answer = () => {}
    save.mockImplementationOnce(((data: object) => new Promise((done) => {
      answer = () => { const made = { id: 9, ...data } as WeightLog; server = [made, ...server]; done(made) }
    })) as never)
    await removeToday()
    await fireEvent.press(screen.getByRole('button', { name: /^Log 1/ }))
    await settle()
    await press('Undo')
    expect(save).toHaveBeenCalledTimes(1)
    await act(async () => { answer() })
    await settle()
    expect(screen.getByText('You already did today')).toBeTruthy()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('asks before a refused one is sent again onto a taken day', async () => {
    server = [log(4, taken, 190)]
    useLogOutbox.setState({ entries: [waiting(taken, 181, 'rejected')] })
    await render(<Weight />)
    await settle()
    await fireEvent.press(screen.getByRole('button', { name: /, Not accepted$/ }))
    await fireEvent.press(await screen.findByText('Edit and retry'))
    await act(async () => { await new Promise((r) => setTimeout(r, 900)) })
    await press('Edit and retry')
    expect(screen.getByText('That day already has a weigh-in')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
    await press('Use the new one')
    expect(update).toHaveBeenCalledWith(4, expect.objectContaining({ weight: 181 }))
    expect(useLogOutbox.getState().entries).toHaveLength(0)
  })
})
