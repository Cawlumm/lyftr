import '../../testing/phoneSwitchOn'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { PHONE_OWNER, i18n, type BackupPreview } from '@lyftr/shared'
import { saveExport } from '../../lib/saveExport'
import { useAuthStore, useWorkoutOutbox } from '../../lib/lyftr'
import { storage } from '../../lib/storage'
import { PhoneData } from './PhoneData'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('../../lib/saveExport', () => ({ saveExport: jest.fn(async () => {}) }))
let mockPicked: unknown = { canceled: false, assets: [{ uri: 'file:///cache/x.json', size: 10 }] }
jest.mock('../../lib/documentModules', () => ({ loadDocumentPicker: async () => ({ getDocumentAsync: async () => mockPicked }) }))
jest.mock('expo-file-system', () => ({ File: class { text = async () => 'the file'; delete() {} } }))
jest.mock('../../phone', () => {
  const phone = {
    find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(async () => {}), erase: jest.fn(async () => {}), backend: jest.fn(), info: {},
    backup: {
      write: jest.fn(async () => '{"all":1}'), markSaved: jest.fn(async () => {}), lastSaved: jest.fn(async () => null),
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

it('saves a file through the share sheet and notes that one was made', async () => {
  phone.backup.lastSaved.mockResolvedValueOnce(null).mockResolvedValue('2026-03-05T12:00:00Z')
  await render(<PhoneData />)
  expect(screen.getByText('Last backup file: never.')).toBeTruthy()
  await tap(/^Save a backup/)
  expect(saveExport).toHaveBeenCalledWith(expect.objectContaining({ text: '{"all":1}', fileName: expect.stringMatching(/^lyftr-backup-\d{4}-\d\d-\d\d\.json$/) }), expect.anything())
  expect(phone.backup.markSaved).toHaveBeenCalled()
  expect(screen.getByText('Last backup file made: Mar 5, 2026')).toBeTruthy()
})

it('shows what a file holds before loading it, and brings deleted things back only when asked', async () => {
  await render(<PhoneData />)
  await tap(/^Load a backup/)
  expect(screen.getByText('48 workouts, 2 programs, from Mar 2, 2026.')).toBeTruthy()
  expect(phone.backup.load).not.toHaveBeenCalled()
  await tap('Load')
  await closed()
  expect(phone.backup.load).toHaveBeenCalledWith(preview, { bringBackDeleted: false })
  expect(screen.getByText('The file is loaded.')).toBeTruthy()
})

it('says why a file is not loaded', async () => {
  phone.backup.read.mockRejectedValue(Object.assign(new Error('x'), { backupReason: 'newer' }))
  await render(<PhoneData />)
  await tap(/^Load a backup/)
  expect(screen.getByText('A newer version of Lyftr made this file. Update the app, then load it. Nothing was changed.')).toBeTruthy()
  expect(phone.backup.load).not.toHaveBeenCalled()
})

it('deletes everything only after the question, with what was kept for the phone', async () => {
  const entry = { kind: 'workout.create', client_id: 'a', user_id: PHONE_OWNER.user_id, server_url: PHONE_OWNER.server_url, payload: {}, queued_at: 'x', attempts: 0, state: 'pending' }
  await useWorkoutOutbox.getState().enqueue(entry as never)
  await storage.set('lyftr_parked_sessions', JSON.stringify([{ owner: PHONE_OWNER }, { owner: { user_id: 2, server_url: 'http://x' } }]))
  await render(<PhoneData />)
  await tap(/^Delete everything on this phone/)
  expect(screen.getByRole('button', { name: 'Save a backup' })).toBeTruthy() // the question's own
  expect(phone.erase).not.toHaveBeenCalled()
  await tap('Delete everything')
  await closed()
  expect(phone.erase).toHaveBeenCalledTimes(1)
  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, phoneData: false })
  expect(useWorkoutOutbox.getState().entries).toEqual([])
  expect(JSON.parse((await storage.get('lyftr_parked_sessions'))!)).toEqual([{ owner: { user_id: 2, server_url: 'http://x' } }])
})
