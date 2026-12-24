import '../testing/phoneSwitchOn'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { storage } from './storage'
import { useAuthStore, useServerStore, useSettingsStore, useWorkoutOutbox } from './lyftr'
import { takeConnectWish } from './connectWish'
import { finishedOf, useFinished } from './finished'
import { ExerciseImage } from '../components/workouts/ExerciseImage'
import { FinishScreen } from '../components/workouts/FinishScreen'
import { HowItWorks } from '../components/onboarding/HowItWorks'
import { TrainingStep } from '../components/onboarding/TrainingStep'
import Settings from '../../app/(tabs)/settings/index'
import ServerPage from '../../app/(tabs)/settings/server'

jest.mock('expo-router', () => {
  const { useEffect } = require('react')
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => false },
    Redirect: () => null,
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
  }
})
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-secure-store', () => {
  const m = new Map<string, string>()
  return {
    getItemAsync: async (k: string) => m.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { m.set(k, v) },
    deleteItemAsync: async (k: string) => { m.delete(k) },
  }
})
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})
jest.mock('../phone', () => ({ phone: { find: jest.fn(async () => null), start: jest.fn(), rest: jest.fn(async () => {}), erase: jest.fn(), backend: jest.fn(), info: {} } }))

const phone = () => jest.requireMock('../phone').phone as { find: jest.Mock; rest: jest.Mock }
const base = useSettingsStore.getState().settings
const onThePhone = () => act(async () => {
  useServerStore.getState().enterPhone()
  useAuthStore.setState({ user: { id: 1, email: '', created_at: '2026-12-05T10:00:00Z' } as never, isAuthenticated: true, place: 'phone' })
})

beforeAll(async () => { await i18n.changeLanguage('en') })
beforeEach(() => {
  useSettingsStore.setState({ settings: { ...base, display_name: '', days_per_week: 3 }, loaded: true, loadFailed: false, fetch: jest.fn().mockResolvedValue(undefined) })
  useWorkoutOutbox.setState({ entries: [] })
})
afterEach(async () => {
  await act(async () => {
    useServerStore.getState().leavePhone()
    useAuthStore.setState({ user: null, isAuthenticated: false, place: null })
    useFinished.getState().clear()
  })
})

// The start table: someone with a server who updates sees none of the phone way.
it('a stored session and address start on the server, and the phone is never opened', async () => {
  await storage.set('server_url', 'https://lyftr.example.com')
  await storage.set('access_token', 'tok')
  await storage.set('user', JSON.stringify({ id: 4, email: 'sam@example.com', created_at: '2026-01-10T00:00:00Z' }))
  await useServerStore.getState().hydrate()
  await act(async () => { await useAuthStore.getState().hydrate() })
  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, place: 'server' })

  await render(<Settings />)
  for (const words of ['sam@example.com', 'Password', 'Sign out', 'With Lyftr since January 2026']) expect(screen.getByText(words)).toBeTruthy()
  expect(screen.queryByText('Kept on this phone.')).toBeNull()
  expect(screen.queryByText('Connect my own server')).toBeNull()
  expect(phone().find).not.toHaveBeenCalled()
})

describe('Settings on the phone', () => {
  it('has no account and no server, and says where the data is', async () => {
    await onThePhone()
    await render(<Settings />)
    expect(screen.getByText('On this phone since December 2026')).toBeTruthy()
    expect(screen.getByText('Not set')).toBeTruthy()
    expect(screen.getByText('Kept on this phone.')).toBeTruthy()
    expect(screen.getByText('Connect my own server')).toBeTruthy()
    expect(screen.getByText('Your data on this phone stays on this phone. Moving it to your server comes in the next version.')).toBeTruthy()
    for (const words of ['Email', 'Password', 'Sign out', 'Delete account', 'Server', 'Save a backup', 'Load a backup', 'Delete everything on this phone']) {
      expect(screen.queryByText(words)).toBeNull()
    }
    expect(JSON.stringify(screen.toJSON())).not.toContain('"phone"')
  })

  it('connecting a server leaves the phone, keeping its data, and asks Welcome for the sign-in', async () => {
    await onThePhone()
    await render(<Settings />)
    await act(async () => { await fireEvent.press(screen.getByText('Connect my own server')) })
    await act(async () => { await fireEvent.press(screen.getByRole('button', { name: 'Connect' })) })
    expect(phone().rest).toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, phoneData: true })
    expect(takeConnectWish()).toBe(true)
  })

  it('the server page shows no address either', async () => {
    await onThePhone()
    await render(<ServerPage />)
    expect(screen.queryByText('Backend')).toBeNull()
    expect(screen.queryByText('Server URL')).toBeNull()
    expect(screen.getAllByText('Connect my own server').length).toBeGreaterThan(0)
  })
})

describe('the finish page on the phone', () => {
  const finish = (first: boolean) => {
    const set = { set_number: 1, target_reps: 10, target_weight: 0, actual_reps: 10, actual_weight: 0, completed: true }
    const session = { name: 'A', started_at: '2026-12-21T17:00:00Z', tz_offset_minutes: 0, client_id: 'cid', exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Leg Press' }, notes: '', sets: [set] }] }
    useFinished.getState().set(finishedOf(session as never, Date.parse(session.started_at) + 600_000, { week: [], first, bests: null }))
  }
  const queue = () => useWorkoutOutbox.setState({ entries: [{ client_id: 'cid', server_url: 'phone', user_id: 1, state: 'pending', payload: {}, session: { exercises: [] }, queued_at: '2026-12-21T17:10:00Z' } as never] })

  it('says once, after the first workout, that it is saved on this phone', async () => {
    await onThePhone()
    finish(true)
    await render(<FinishScreen />)
    expect(screen.getByText('Saved on this phone.')).toBeTruthy()
  })

  it('says nothing of it after a later one', async () => {
    await onThePhone()
    finish(false)
    await render(<FinishScreen />)
    expect(screen.queryByText('Saved on this phone.')).toBeNull()
  })

  it('never says it uploads: what the database did not take is not saved yet', async () => {
    await onThePhone()
    queue()
    finish(true)
    await render(<FinishScreen />)
    expect(screen.getByText('Not saved yet. It will be tried again.')).toBeTruthy()
    expect(screen.queryByText(/upload/i)).toBeNull()
    expect(screen.queryByText('Saved on this phone.')).toBeNull()
  })
})

it('the experience row names those who are back after a break', async () => {
  await render(<TrainingStep step={2} total={5} days={3} experience={null} onDays={() => {}} onExperience={() => {}} error={null} onContinue={() => {}} onSkip={() => {}} onRetry={() => {}} />)
  expect(screen.getByText('6 months to 2 years, or back after a long break')).toBeTruthy()
})

it('How it works is a plain page', async () => {
  await render(<HowItWorks />)
  expect(screen.getByText('How Lyftr works things out')).toBeTruthy()
  expect(screen.getByText('The plan has no weights. You choose them.')).toBeTruthy()
})

it('no picture is asked of the phone as if it were a server', async () => {
  await onThePhone()
  await render(<ExerciseImage url="/api/v1/media/exercises/1.jpg" />)
  expect(JSON.stringify(screen.toJSON())).not.toContain('media')
})
