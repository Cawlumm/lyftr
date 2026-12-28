import '../../testing/phoneSwitchOn'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { PHONE_OWNER, i18n, type BackupPreview } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { saveExport } from '../../lib/saveExport'
import { useAuthStore, useWorkoutOutbox } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { BackupScreen } from './BackupScreen'
import { PhoneData } from './PhoneData'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: require('react-native').View }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
const mockPush = jest.fn()
jest.mock('expo-router', () => ({ router: { push: (to: string) => mockPush(to) } }))
jest.mock('../../lib/saveExport', () => ({ saveExport: jest.fn(async () => {}) }))
let mockPicked: unknown = { canceled: false, assets: [{ uri: 'file:///cache/x.json', size: 10 }] }
jest.mock('../../lib/documentModules', () => ({ loadDocumentPicker: async () => ({ getDocumentAsync: async () => mockPicked }) }))
const mockRead = jest.fn(async (_uri: string) => 'the file')
const mockDeleted = jest.fn()
const mockWritten = jest.fn(async (_text: string) => {})
const mockFolder = jest.fn()
jest.mock('expo-file-system', () => ({
  File: class { uri: string; constructor(uri: string) { this.uri = uri } text() { return mockRead(this.uri) } delete() { mockDeleted(this.uri) } },
  Directory: { pickDirectoryAsync: () => mockFolder() },
}))
const mockLegacy = jest.fn(async (_uri: string) => 'the file, the other way')
jest.mock('expo-file-system/legacy', () => ({ readAsStringAsync: (uri: string) => mockLegacy(uri) }))
jest.mock('../../phone', () => {
  const phone = {
    find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(async () => {}), erase: jest.fn(async () => {}), backend: jest.fn(), info: {},
    backup: {
      write: jest.fn(async () => '{"all":1}'), markSaved: jest.fn(async () => {}), lastSaved: jest.fn(async () => null), lastSavedHere: jest.fn(async () => false),
      read: jest.fn(), load: jest.fn(async () => {}), setAside: jest.fn(),
    },
  }
  return { phone }
})
const { phone } = require('../../phone')

const preview: BackupPreview = { exportedAt: '2026-03-02T12:00:00Z', counts: { workout: 48, program: 2 }, deletedHere: 3, leftOut: 0, contents: {} }
// A sheet says it has gone a moment after it closes.
const closed = () => act(async () => { jest.advanceTimersByTime(1000) })
const tap = (name: string | RegExp) => act(async () => { await fireEvent.press(screen.getByRole('button', { name })) })

beforeAll(async () => { await i18n.changeLanguage('en') })
beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  phone.backup.read.mockResolvedValue(preview)
  useAuthStore.setState({ isAuthenticated: true, place: 'phone' })
})
afterEach(() => { jest.useRealTimers() })

it('keeps the files one tap away from Settings, without an account', async () => {
  await render(<PhoneData title="Account" />)
  await tap(/^Export and restore/)
  expect(mockPush).toHaveBeenCalledWith('/settings/backup')
})

it('saves a file through the share sheet and notes that one was made', async () => {
  phone.backup.lastSaved.mockResolvedValueOnce(null).mockResolvedValue('2026-03-05T12:00:00Z')
  await render(<BackupScreen />)
  expect(screen.getByText('Last backup file: never.')).toBeTruthy()
  await tap(/^Save a copy/)
  expect(saveExport).toHaveBeenCalledWith(expect.objectContaining({ text: '{"all":1}', fileName: expect.stringMatching(/^lyftr-backup-\d{4}-\d\d-\d\d\.json$/) }), expect.anything())
  expect(phone.backup.markSaved).toHaveBeenCalled()
  expect(screen.getByText('Last backup file made: Mar 5, 2026. Lyftr cannot see whether you kept it.')).toBeTruthy()
})

it('says where the last file is only when it was written there', async () => {
  phone.backup.lastSaved.mockResolvedValue('2026-03-05T12:00:00Z')
  phone.backup.lastSavedHere.mockResolvedValueOnce(true)
  await render(<BackupScreen />)
  expect(screen.getByText('Last backup file: Mar 5, 2026, in the folder you picked.')).toBeTruthy()
  phone.backup.lastSaved.mockResolvedValue(null)
})

it('says when a file holds nothing new', async () => {
  phone.backup.read.mockResolvedValue({ ...preview, deletedHere: 0, allHere: true })
  await render(<BackupScreen />)
  await tap(/^Load a copy/)
  expect(screen.getByText('Everything in it is already on this phone. Loading it changes nothing.')).toBeTruthy()
})

it('shows what a file holds before loading it, and brings deleted things back only when asked', async () => {
  await render(<BackupScreen />)
  await tap(/^Load a copy/)
  expect(screen.getByText('48 workouts, 2 programs, from Mar 2, 2026.')).toBeTruthy()
  expect(phone.backup.load).not.toHaveBeenCalled()
  await tap('Load')
  await closed()
  expect(phone.backup.load).toHaveBeenCalledWith(preview, { bringBackDeleted: false })
  expect(screen.getByText('The file is loaded.')).toBeTruthy()
})

it('says why a file is not loaded', async () => {
  phone.backup.read.mockRejectedValue(Object.assign(new Error('x'), { backupReason: 'newer' }))
  await render(<BackupScreen />)
  await tap(/^Load a copy/)
  expect(screen.getByText('A newer version of Lyftr made this file. Update the app, then load it. Nothing was changed.')).toBeTruthy()
  expect(phone.backup.load).not.toHaveBeenCalled()
})

it('Start again leaves none of the old settings, and no other account loses its own', async () => {
  // Signed out: nothing else removes the note on this path.
  useAuthStore.setState({ isAuthenticated: false, place: null, hydrate: jest.fn(async () => {}) })
  await act(async () => { await jest.advanceTimersByTimeAsync(10) })
  await storage.set('lyftr_settings_copy', JSON.stringify({ '1@phone': { display_name: 'Old Name' }, '2@http://x': {} }))
  phone.backup.setAside.mockResolvedValueOnce(true)
  await backupFiles!.startAgain()
  expect(JSON.parse((await storage.get('lyftr_settings_copy'))!)).toEqual({ '2@http://x': {} })
})

it('deletes everything only after the question, with what was kept for the phone', async () => {
  const entry = { kind: 'workout.create', client_id: 'a', user_id: PHONE_OWNER.user_id, server_url: PHONE_OWNER.server_url, payload: {}, queued_at: 'x', attempts: 0, state: 'pending' }
  await useWorkoutOutbox.getState().enqueue(entry as never)
  await storage.set('lyftr_week', JSON.stringify({ owner: PHONE_OWNER, days: [] }))
  await storage.set('lyftr_picked_day', JSON.stringify({ owner: '1@phone', day: '2099-01-01', after: '' }))
  await storage.set('lyftr_new_starter', JSON.stringify({ owner: '1@phone', request: {} }))
  await storage.set('lyftr_onboarding_draft', JSON.stringify({ owner: { user_id: 2, server_url: 'http://x' } }))
  await storage.set('lyftr_settings_copy', JSON.stringify({ '1@phone': { display_name: 'Old' }, '2@http://x': {} }))
  // Gone before the database is: an app killed in between leaves nothing for the next person.
  phone.erase.mockImplementationOnce(async () => {
    expect(await storage.get('lyftr_week')).toBeNull()
    // The phone's settings only; the sign-out that follows clears the whole note, as any does.
    expect(Object.keys(JSON.parse((await storage.get('lyftr_settings_copy'))!))).toEqual(['2@http://x'])
    expect(useWorkoutOutbox.getState().entries).toEqual([])
  })
  await storage.set('lyftr_parked_sessions', JSON.stringify([{ owner: PHONE_OWNER }, { owner: { user_id: 2, server_url: 'http://x' } }]))
  await render(<PhoneData />)
  await tap(/^Delete everything on this phone/)
  expect(screen.getByRole('button', { name: 'Save a copy' })).toBeTruthy() // the question's own
  expect(phone.erase).not.toHaveBeenCalled()
  await tap('Delete everything')
  await closed()
  expect(phone.erase).toHaveBeenCalledTimes(1)
  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, phoneData: false })
  expect(useWorkoutOutbox.getState().entries).toEqual([])
  expect(await storage.get('lyftr_week')).toBeNull()
  expect(await storage.get('lyftr_new_starter')).toBeNull()
  expect(await storage.get('lyftr_picked_day')).toBeNull()
  // Another account's notes stay.
  expect(await storage.get('lyftr_onboarding_draft')).not.toBeNull()
  expect(JSON.parse((await storage.get('lyftr_parked_sessions'))!)).toEqual([{ owner: { user_id: 2, server_url: 'http://x' } }])
})

// Android: its own address for a picked file, and its own way to keep one on the phone.
describe('on Android', () => {
  const onAndroid = () => {
    let files!: NonNullable<typeof backupFiles>
    let own: any
    jest.isolateModules(() => {
      require('react-native').Platform.OS = 'android'
      files = require('../../lib/backupFiles').backupFiles
      own = require('../../phone').phone
    })
    return { files, phone: own }
  }
  const folder = { createFile: jest.fn(() => ({ write: mockWritten, delete: () => mockDeleted('new file') })) }
  beforeEach(() => {
    mockFolder.mockResolvedValue(folder)
    mockPicked = { canceled: false, assets: [{ uri: 'content://downloads/document/7', size: 10 }] }
    jest.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('reads the file where it lies and leaves it there', async () => {
    await backupFiles!.pick()
    expect(mockRead).toHaveBeenCalledWith('content://downloads/document/7')
    expect(phone.backup.read).toHaveBeenCalledWith('the file')
  })

  it('reads it the other way when the first fails, and says so when both do', async () => {
    mockRead.mockRejectedValueOnce(new Error('missing permission'))
    await backupFiles!.pick()
    expect(phone.backup.read).toHaveBeenCalledWith('the file, the other way')
    mockRead.mockRejectedValueOnce(new Error('missing permission'))
    mockLegacy.mockRejectedValueOnce(new Error('nor this'))
    await expect(backupFiles!.pick()).rejects.toMatchObject({ backupReason: 'unread' })
    expect(console.warn).toHaveBeenCalledWith('[backup] read failed:', 'Error: missing permission', '')
    expect(console.warn).toHaveBeenCalledWith('[backup] load failed:', expect.any(String), 'Error: nor this')
  })

  it('notes a date only when a file was written into a folder', async () => {
    const { files, phone: own } = onAndroid()
    mockFolder.mockRejectedValueOnce(new Error('The file picker was cancelled by the user'))
    expect(await files.saveHere!()).toBe(false)
    mockWritten.mockRejectedValueOnce(new Error('no room'))
    await expect(files.saveHere!()).rejects.toThrow('no room')
    expect(mockDeleted).toHaveBeenCalledWith('new file')
    expect(own.backup.markSaved).not.toHaveBeenCalled()
    expect(await files.saveHere!()).toBe(true)
    expect(mockWritten).toHaveBeenLastCalledWith('{"all":1}')
    expect(own.backup.markSaved).toHaveBeenCalledTimes(1)
  })
})
