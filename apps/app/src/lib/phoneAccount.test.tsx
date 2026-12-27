import '../testing/phoneSwitchOn'
import { AppState } from 'react-native'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { AccountDeps, PhoneAccountState } from '@lyftr/shared'

// How the app holds the account: what starts a visit, and what a visit makes it read again.
process.env.EXPO_PUBLIC_CLOUD_SERVER_URL = 'https://cloud.lyftr.local'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => {} }))
let mockDeps: AccountDeps
const mockCalls: string[] = []
jest.mock('../phone', () => {
  const { create } = require('zustand')
  const use = create(() => ({ session: 'none', email: null, isHydrated: true, at: null, waiting: 0, refused: 0, problem: null }))
  const called = (name: string) => jest.fn(async () => { mockCalls.push(name) })
  const phone = {
    find: jest.fn(async () => null), start: jest.fn(), rest: called('rest'), erase: called('erase'), backend: () => ({ userAPI: { getSettings: called('getSettings') } }), info: {},
    backup: { due: async () => true, lastSaved: async () => null, lastSavedHere: async () => false },
    account: (deps: unknown) => {
      mockDeps = deps as AccountDeps
      return { use, hydrate: called('hydrate'), opened: called('opened'), closing: called('closing'), signOut: called('signOut') }
    },
  }
  return { phone }
})
const { useAuthStore, useBests, useSettingsStore, useServerStore } = require('./lyftr') as typeof import('./lyftr')
const { phoneAccount } = require('./phoneAccount') as typeof import('./phoneAccount')
const { usePhoneSync } = require('./usePhoneSync') as typeof import('./usePhoneSync')
const { useOnReceived } = require('./received') as typeof import('./received')
const { backupFiles } = require('./backupFiles') as typeof import('./backupFiles')
const { PhoneData } = require('../components/settings/PhoneData') as typeof import('../components/settings/PhoneData')

const account = (more: Partial<PhoneAccountState>) => act(async () => { phoneAccount!.use.setState(more) })
const leave = () => act(async () => { useAuthStore.setState({ isAuthenticated: false, place: null, user: null }) })
beforeEach(async () => {
  mockCalls.length = 0
  await act(async () => { useServerStore.getState().enterPhone(); useAuthStore.setState({ isAuthenticated: true, place: 'phone', user: { id: 1, email: '', created_at: '' } as never }) })
  mockCalls.length = 0
})

it('visits when the app is opened, comes back to the front and goes to the back, on the phone only', async () => {
  let tell: (state: string) => void = () => {}
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, cb) => { tell = cb as never; return { remove: () => { tell = () => {} } } as never })
  await renderHook(() => usePhoneSync())
  expect(mockCalls).toEqual(['hydrate', 'opened'])
  tell('inactive')
  tell('background')
  tell('active')
  expect(mockCalls.slice(2)).toEqual(['closing', 'opened'])
  expect(mockDeps.inUse()).toBe(true)
  await leave()
  expect(mockDeps.inUse()).toBe(false)
  tell('active')
  expect(mockCalls.filter((c) => c === 'opened')).toHaveLength(2)
  spy.mockRestore()
})

it('reads again what came from another phone, the settings only when they came', async () => {
  const reread = jest.spyOn(useSettingsStore.getState(), 'reread').mockResolvedValue()
  const bests = jest.spyOn(useBests.getState(), 'changed').mockImplementation(() => {})
  const page = jest.fn()
  await renderHook(() => useOnReceived(page))
  expect(page).not.toHaveBeenCalled()
  await act(async () => mockDeps.onReceived(new Set(['workout'])))
  expect([reread.mock.calls.length, bests.mock.calls.length, page.mock.calls.length]).toEqual([0, 1, 1])
  await act(async () => mockDeps.onReceived(new Set(['settings'])))
  expect([reread.mock.calls.length, bests.mock.calls.length, page.mock.calls.length]).toEqual([1, 1, 2])
})

it('leaves the account before the data is deleted', async () => {
  await act(async () => { await backupFiles!.erase() })
  expect(mockCalls.indexOf('signOut')).toBeGreaterThanOrEqual(0)
  expect(mockCalls.indexOf('signOut')).toBeLessThan(mockCalls.indexOf('erase'))
})

it('Settings says nothing of an account until there is one', async () => {
  await render(<PhoneData title="Your data" />)
  expect(screen.queryByTestId('backed-up')).toBeNull()
  expect(screen.getByText('Last backup file: never.')).toBeTruthy()
  await account({ session: 'in', at: new Date().toISOString() })
  expect(screen.getByTestId('backed-up')).toHaveTextContent(/^Backed up today at/)
  expect(screen.queryByText('Last backup file: never.')).toBeNull()
  await account({ problem: 'signal' })
  expect(screen.getByTestId('backed-up')).toHaveTextContent(/^Waiting for signal/)
})

it.each([
  ['all of it is in the account', {}, /Your account keeps its copy/],
  ['something was not sent', { waiting: 1 }, /Not all of it is in your account/],
  ['the server refused an entry', { refused: 1 }, /Not all of it is in your account/],
  ['no visit has been made yet', { at: null }, /Not all of it is in your account/],
])('"Delete everything" promises a copy only when there is one: %s', async (_name, more, words) => {
  await account({ session: 'in', at: new Date().toISOString(), waiting: 0, refused: 0, problem: null, ...more })
  await render(<PhoneData title="Your data" />)
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Delete everything on this phone' })) })
  expect(screen.getByText(words)).toBeTruthy()
})

it.each([
  ['all of it is in the account', {}, false],
  ['the server refused an entry', { refused: 1 }, true],
])('the reminder to save a file when %s', async (_name, more, due) => {
  await account({ session: 'in', at: new Date().toISOString(), waiting: 0, refused: 0, problem: null, ...more })
  expect(await backupFiles!.due()).toBe(due)
})
