import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n } from '@lyftr/shared'
import { useWorkoutSession } from '../../lib/lyftr'
import { BackupReminder } from './BackupReminder'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => {
  const { useEffect } = require('react')
  return { router: { navigate: jest.fn() }, useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]) }
})
jest.mock('../../lib/backupFiles', () => ({ backupFiles: { due: jest.fn(async () => true), later: jest.fn(async () => {}) } }))
const files = jest.requireMock('../../lib/backupFiles').backupFiles as { due: jest.Mock; later: jest.Mock }
const { router } = jest.requireMock('expo-router')
const TITLE = 'Your workouts are only on this phone.'
const press = (name: string) => act(async () => { await fireEvent.press(screen.getByRole('button', { name })) })

beforeAll(async () => { await i18n.changeLanguage('en') })
afterEach(async () => { await act(async () => { useWorkoutSession.setState({ session: null }) }) })

it('leads to Export and restore, and goes away on Not now', async () => {
  await render(<BackupReminder />)
  expect(screen.getByText(TITLE)).toBeTruthy()
  await press('Save a file')
  expect(router.navigate).toHaveBeenCalledWith('/settings/backup')
  await press('Not now')
  expect(files.later).toHaveBeenCalled()
  expect(screen.queryByText(TITLE)).toBeNull()
})

it('says nothing when not due', async () => {
  files.due.mockResolvedValueOnce(false)
  await render(<BackupReminder />)
  expect(screen.queryByText(TITLE)).toBeNull()
})

it('says nothing while a workout runs', async () => {
  useWorkoutSession.setState({ session: { name: 'Legs', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [] } })
  await render(<BackupReminder />)
  expect(screen.queryByText(TITLE)).toBeNull()
})
