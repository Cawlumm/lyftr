import '../testing/phoneSwitchOn'
import { AppState } from 'react-native'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { AccountDeps, PhoneAccountState } from '@lyftr/shared'

// How the app holds the account: what starts a visit, and what a visit makes it read again.
process.env.EXPO_PUBLIC_CLOUD_SERVER_URL = 'https://cloud.lyftr.local'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: require('react-native').View }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }))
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
const { useHistoryChanges } = require('./historyChanges') as typeof import('./historyChanges')
const { backupFiles } = require('./backupFiles') as typeof import('./backupFiles')
const { PhoneData } = require('../components/settings/PhoneData') as typeof import('../components/settings/PhoneData')
const { BackupScreen } = require('../components/settings/BackupScreen') as typeof import('../components/settings/BackupScreen')
const { BackupReminder } = require('../components/dashboard/BackupReminder') as typeof import('../components/dashboard/BackupReminder')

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

it('reads the session again in front while it could not be read, and then visits', async () => {
  let tell: (state: string) => void = () => {}
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, cb) => { tell = cb as never; return { remove: () => {} } as never })
  await account({ isHydrated: false })
  await renderHook(() => usePhoneSync())
  mockCalls.length = 0
  await act(async () => { tell('active') })
  expect(mockCalls).toEqual(['hydrate', 'opened'])
  await account({ isHydrated: true })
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
  await render(<PhoneData title="Account" />)
  expect(screen.queryByTestId('backed-up')).toBeNull()
  expect(screen.getByText('Export and restore')).toBeTruthy()
  await account({ session: 'in', at: new Date().toISOString() })
  expect(screen.getByTestId('backed-up')).toHaveTextContent(/^Backed up today at/)
  // The files are behind the account then.
  expect(screen.queryByText('Export and restore')).toBeNull()
  await account({ problem: 'signal' })
  expect(screen.getByTestId('backed-up')).toHaveTextContent(/^Waiting for signal/)
})

it('the files\' page says nothing of a last file that never was, with an account keeping a copy', async () => {
  await account({ session: 'none', at: null, problem: null })
  await render(<BackupScreen />)
  expect(screen.getByText('Last backup file: never.')).toBeTruthy()
  await account({ session: 'in', at: new Date().toISOString() })
  expect(screen.queryByText('Last backup file: never.')).toBeNull()
  expect(screen.getByText('Save a copy')).toBeTruthy()
})

it('with an account signing out clears the phone, so there is no second way to do it', async () => {
  await account({ session: 'in', at: new Date().toISOString() })
  await render(<PhoneData title="Account" />)
  expect(screen.queryByText('Delete everything on this phone')).toBeNull()
  expect(screen.queryByText('Connect my own server')).toBeNull()
})

it.each<[string, Partial<PhoneAccountState>, boolean]>([
  ['all of it is in the account', {}, false],
  ['the server refused an entry', { refused: 1 }, true],
  ['the account is still being read', { isHydrated: false, session: 'none', at: null }, false],
  ['the first exchange is under way', { at: null }, false],
  ['the first exchange failed', { at: null, problem: 'server' }, true],
  ['nobody is signed in', { session: 'none', at: null }, true],
])('the reminder to save a file when %s', async (_name, more, due) => {
  await account({ session: 'in', at: new Date().toISOString(), waiting: 0, refused: 0, problem: null, isHydrated: true, ...more })
  expect(await backupFiles!.due()).toBe(due)
})

it('the reminder on Home goes as soon as the account says it has a copy', async () => {
  await account({ session: 'in', at: null, refused: 0, problem: 'server', isHydrated: true })
  await render(<BackupReminder />)
  expect(await screen.findByText('Your workouts are only on this phone.')).toBeTruthy()
  await account({ at: new Date().toISOString(), problem: null })
  expect(screen.queryByText('Your workouts are only on this phone.')).toBeNull()
})

it('workouts that came from another phone count as a change of the history, settings alone do not', async () => {
  const before = useHistoryChanges.getState().count
  await act(async () => { mockDeps.onReceived(new Set(['settings'])) })
  expect(useHistoryChanges.getState().count).toBe(before)
  await act(async () => { mockDeps.onReceived(new Set(['workout'])) })
  expect(useHistoryChanges.getState().count).toBe(before + 1)
})
