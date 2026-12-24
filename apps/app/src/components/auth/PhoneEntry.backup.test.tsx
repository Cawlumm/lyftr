import '../../testing/phoneSwitchOn'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { useAuthStore } from '../../lib/lyftr'
import { PhoneEntry } from './PhoneEntry'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('../../lib/documentModules', () => ({ loadDocumentPicker: async () => ({ getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///cache/x.json', size: 10 }] }) }) }))
jest.mock('expo-file-system', () => ({ File: class { text = async () => 'the file'; delete() {} } }))
jest.mock('./DemoButton', () => ({ DemoButton: () => null, useDemoSignIn: () => ({ busy: false, press: jest.fn() }) }))
jest.mock('../../phone', () => ({
  phone: {
    find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(async () => {}), erase: jest.fn(), backend: jest.fn(), info: {},
    backup: { read: jest.fn(), load: jest.fn(async () => {}), setAside: jest.fn(async () => true), trouble: jest.fn(async () => 'unreadable') },
  },
}))
const { phone } = require('../../phone')

const preview = { exportedAt: null, counts: { workout: 1 }, deletedHere: 0, leftOut: 2, contents: {} }
const enterPhone = jest.fn(async () => {})
const hydrate = jest.fn(async () => {})
const tap = (name: string | RegExp) => act(async () => { await fireEvent.press(screen.getByRole('button', { name })) })
// A sheet says it has gone a moment after it closes, and what waited for that runs then.
const closed = () => act(async () => { await jest.advanceTimersByTimeAsync(1000) })

beforeAll(async () => { await i18n.changeLanguage('en') })
beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  phone.backup.read.mockResolvedValue(preview)
  useAuthStore.setState({ isAuthenticated: false, place: null, phoneData: false, phoneFailed: false, enterPhone, hydrate })
})
afterEach(() => { jest.useRealTimers() })

it('loads a file from Welcome back and goes into the app', async () => {
  await render(<PhoneEntry onServer={() => {}} />)
  expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull()
  await tap("I've used Lyftr before")
  await act(async () => { await fireEvent.press(screen.getByText('Load a backup file')) })
  await closed()
  expect(screen.getByText('1 workout.')).toBeTruthy()
  expect(screen.getByText(/2 entries in it cannot be read/)).toBeTruthy()
  await tap('Load')
  await closed()
  expect(phone.backup.load).toHaveBeenCalledWith(preview, { bringBackDeleted: false })
  expect(phone.backup.setAside).not.toHaveBeenCalled()
  expect(enterPhone).toHaveBeenCalledTimes(1)
})

it('with data that cannot be opened, a file takes its place only after the question', async () => {
  useAuthStore.setState({ phoneFailed: true })
  await render(<PhoneEntry onServer={() => {}} />)
  expect(screen.getByText('The data on this phone could not be opened.')).toBeTruthy()
  await tap('Load a backup file')
  expect(phone.backup.setAside).not.toHaveBeenCalled()
  await tap('Load')
  await closed()
  expect(phone.backup.setAside).toHaveBeenCalledTimes(1)
  expect(phone.backup.load).toHaveBeenCalledTimes(1)
  expect(enterPhone).toHaveBeenCalledTimes(1)
})

it('says the old data was put aside when the load after that fails', async () => {
  useAuthStore.setState({ phoneFailed: true })
  phone.backup.load.mockRejectedValueOnce(new Error('disk is full'))
  await render(<PhoneEntry onServer={() => {}} />)
  await tap('Load a backup file')
  await tap('Load')
  await closed()
  expect(screen.getByText('The file could not be loaded. The data that could not be opened is put aside on this phone, unchanged.')).toBeTruthy()
  expect(screen.queryByText(/Nothing was changed/)).toBeNull()
})

it.each([['full', 'There is no room left on this phone. Free some space and try again.'], ['newer', 'The data on this phone could not be opened.'], [null, 'The data on this phone could not be opened.']])(
  'data that is not opened for %s offers only another try', async (why, words) => {
    phone.backup.trouble.mockResolvedValueOnce(why)
    useAuthStore.setState({ phoneFailed: true })
    await render(<PhoneEntry onServer={() => {}} />)
    expect(screen.getByText(words)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Load a backup file' })).toBeNull()
  })

it('starts again only after the question, keeping the old file aside', async () => {
  useAuthStore.setState({ phoneFailed: true })
  await render(<PhoneEntry onServer={() => {}} />)
  await tap('Start again')
  expect(screen.getByText('You start with nothing. The data that could not be opened is put aside on this phone.')).toBeTruthy()
  expect(phone.backup.setAside).not.toHaveBeenCalled()
  // The question's own button is the last of the two.
  await act(async () => { await fireEvent.press(screen.getAllByRole('button', { name: 'Start again' }).at(-1)!) })
  await closed()
  expect(phone.backup.setAside).toHaveBeenCalledTimes(1)
  expect(hydrate).toHaveBeenCalledTimes(1)
})
