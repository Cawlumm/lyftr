import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, type PhoneAccountState } from '@lyftr/shared'
import { BackedUpLine, backedUpText } from './BackedUpLine'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))

const state = (more: Partial<PhoneAccountState> = {}): PhoneAccountState => ({
  session: 'in', email: 'a@lyftr.local', deleting: false, isHydrated: true, at: null, waiting: 0, refused: 0, photos: 0, photosRefused: 0, photosOn: false, problem: null, ...more,
})
const text = (more: Partial<PhoneAccountState>) => backedUpText(i18n.t as never, state(more))

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 2, 4, 18, 0) })
  await i18n.changeLanguage('en')
})
afterEach(() => { jest.useRealTimers() })

const today = new Date(2026, 2, 4, 14, 10).toISOString()
const before = new Date(2026, 2, 2, 9, 5).toISOString()

it('says when it was last backed up, and what it waits for', () => {
  expect(text({ at: today })).toMatch(/^Backed up today at (14:10|2:10\sPM)\.$/i)
  expect(text({ at: before })).toMatch(/^Backed up Mar 2 at (09:05|9:05\sAM)\.$/i)
  expect(text({})).toBe('Backing up your data.')
  expect(text({ problem: 'signal' })).toBe('Waiting for signal.')
  expect(text({ problem: 'signal', at: today, waiting: 2 })).toMatch(/^Waiting for signal\. Backed up today at/)
  // The plan's end is the whole message.
  expect(text({ problem: 'lapsed', at: today })).toBe('Your plan has ended. New entries stay on this phone only.')
  expect(text({ session: 'ended', at: today })).toMatch(/^Not backing up\. Sign in again/)
  expect(text({ session: 'ended', deleting: true, at: today })).toBe('Your account may already be deleted.')
})

it('has words for every reason, in both languages', async () => {
  for (const language of ['en', 'es']) {
    await i18n.changeLanguage(language)
    for (const problem of ['signal', 'server', 'lapsed', 'full', 'clock', 'other'] as const) expect(text({ problem })).not.toMatch(/settings\.|\{\{/)
  }
  expect(text({ at: today })).toMatch(/^Copia guardada hoy, /)
})

it('names what could not be backed up', async () => {
  await render(<BackedUpLine account={state({ at: today, refused: 2 })} />)
  expect(screen.getByText('2 entries could not be backed up. They are still on this phone.')).toBeTruthy()
})

it('tells photos apart: on their way, and the ones the account would not take', async () => {
  await render(<BackedUpLine account={state({ at: today, waiting: 1, refused: 3, photos: 3, photosRefused: 2 })} />)
  expect(screen.getByText('1 photo is on its way to your account.')).toBeTruthy()
  expect(screen.getByText('1 entry could not be backed up. It is still on this phone.')).toBeTruthy()
  expect(screen.getByText(/^2 photos of exercises could not be backed up\. Your account may have no room/)).toBeTruthy()
})
