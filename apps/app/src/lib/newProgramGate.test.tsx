// New program past the routine limit: "Make one for me" asks before its questions, like the other ways.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { client, useAuthStore, useServerStore } from './lyftr'
import { NewProgram } from '../components/program/NewProgram'
import { refreshShop, useShop } from '../shop'
import { FAKE_DELAY, fakeRecord, resetFake, setFake } from '../shop/fake'
import { resetTrySettings, TRY_LIMITS, setTrySettings } from '../shop/trySettings'

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }
jest.mock('expo-router', () => ({ get router() { return mockRouter }, usePathname: () => '/programs/new' }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

const routine = (id: number, starter?: boolean) => ({ id, name: `R${id}`, notes: '', days: [], current_day_index: 0, ...(starter && { starter }) })
const own = [routine(1), routine(2), routine(3)]

beforeEach(async () => {
  FAKE_DELAY.ms = 0
  await i18n.changeLanguage('en')
  await mockAsyncStorage.clear()
  await resetFake()
  await resetTrySettings()
  await setTrySettings({ limits: TRY_LIMITS })
  useShop.setState({ owner: null, kept: null, waiting: false })
  // The limit is the hosted service's: a server of one's own has none.
  useServerStore.setState({ serverUrl: 'phone' })
  useAuthStore.setState({ user: { id: 1 } as never })
  // The store has said "not Pro".
  await refreshShop()
})
afterEach(() => { jest.restoreAllMocks(); jest.clearAllMocks() })

const open = async (routines: object[], row: RegExp) => {
  jest.spyOn(client.programAPI, 'list').mockResolvedValue(routines as never)
  await render(<NewProgram />)
  await act(async () => { fireEvent.press(screen.getByRole('button', { name: row })) })
  await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
}
const asked = () => !!screen.queryByRole('button', { name: 'Make my program' })
const MAKE = /^Make one for me/

it.each<[string, object[], boolean]>([
  ['a first generated plan is free, also with three routines of their own', own, true],
  ['with the free one and two of their own there is room', [routine(9, true), routine(1), routine(2)], true],
  ['a further generated plan is one of their own, and there is no room', [routine(9, true), ...own], false],
  ['a second generated plan counts', [routine(8, true), routine(9, true), routine(1), routine(2)], false],
])('%s', async (_name, routines, may) => {
  await open(routines, MAKE)
  expect(asked()).toBe(may)
  expect(mockRouter.push.mock.calls).toEqual(may ? [] : [['/pro?from=limit']])
})

it('a copy is never the free one', async () => {
  await open(own, /^Copy one of mine/)
  expect(mockRouter.push).toHaveBeenCalledWith('/pro?from=limit')
})

describe('the free routines, counted before the limit is met', () => {
  const show = async (routines: object[]) => {
    jest.spyOn(client.programAPI, 'list').mockResolvedValue(routines as never)
    await render(<NewProgram />)
    await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
  }

  it.each<[string, object[], string]>([
    ['none yet', [], '0 of 3 free programs used. Pro has no limit.'],
    ['the starter plan is said not to count', [routine(9, true), routine(1), routine(2)], "2 of 3 free programs used. The plan we made for you doesn't count."],
    ['all of them', [routine(9, true), ...own], 'All 3 free programs used. Pro has no limit.'],
    ['more than the limit, from a time with Pro', [...own, routine(4), routine(5)], 'All 3 free programs used. Pro has no limit.'],
  ])('%s', async (_name, routines, name) => {
    await show(routines)
    fireEvent.press(screen.getByRole('button', { name }))
    expect(mockRouter.push).toHaveBeenCalledWith('/pro?from=limit')
  })

  it.each<[string, () => unknown]>([
    ['no limit from the service', () => setTrySettings({ limits: null })],
    ['a server of one\'s own', () => useServerStore.setState({ serverUrl: 'https://own.example' })],
    ['Pro', () => setFake({ holds: fakeRecord('once') }).then(refreshShop)],
    ['no answer from the store', () => setFake({ next: 'silent' }).then(() => useShop.setState({ kept: null }))],
  ])('nothing with %s', async (_name, set) => {
    await act(async () => { await set() })
    jest.spyOn(client.programAPI, 'list').mockResolvedValue(own as never)
    await render(<NewProgram />)
    await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
    expect(screen.queryByText(/free programs used/)).toBeNull()
  })
})
