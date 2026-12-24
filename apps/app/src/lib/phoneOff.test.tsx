// With the build switch unset the screens say exactly what they said before.
import { act, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { phoneOffered, useAuthStore, useSettingsStore, useWorkoutOutbox } from './lyftr'
import { finishedOf, useFinished } from './finished'
import { WelcomeScreen } from '../components/auth/WelcomeScreen'
import { FinishScreen } from '../components/workouts/FinishScreen'
import { TrainingStep } from '../components/onboarding/TrainingStep'
import Settings from '../../app/(tabs)/settings/index'

jest.mock('expo-router', () => {
  const { useEffect } = require('react')
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => false },
    useRouter: () => ({ navigate: jest.fn() }),
    Redirect: () => null,
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
  }
})
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-reanimated', () => ({ ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => true }))
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

beforeAll(async () => {
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, days_per_week: 3 }, loaded: true, loadFailed: false, fetch: jest.fn().mockResolvedValue(undefined) }))
  useAuthStore.setState({ user: { id: 1, email: 'sam@example.com', created_at: '2026-01-10T00:00:00Z' } as never, isAuthenticated: true, place: 'server' })
})

it('is off', () => expect(phoneOffered).toBe(false))

it('Welcome', async () => {
  await render(<WelcomeScreen />)
  for (const words of ['Simple, fast workout tracking.', 'Get started', 'I already have an account', 'Try demo account']) expect(screen.getByText(words)).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Log every lift. See your progress.' })).toBeTruthy()
  expect(screen.queryByText("I've used Lyftr before")).toBeNull()
})

it('Settings', async () => {
  await render(<Settings />)
  for (const words of ['With Lyftr since January 2026', 'sam@example.com', 'Password', 'Sign out', 'Delete account', 'Server', 'Your data']) expect(screen.getByText(words)).toBeTruthy()
  expect(screen.queryByText('Connect my own server')).toBeNull()
})

it('the finish page', async () => {
  const set = { set_number: 1, target_reps: 10, target_weight: 0, actual_reps: 10, actual_weight: 0, completed: true }
  const session = { name: 'A', started_at: '2026-12-21T17:00:00Z', tz_offset_minutes: 0, client_id: 'cid', exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Leg Press' }, notes: '', sets: [set] }] }
  useWorkoutOutbox.setState({ entries: [{ client_id: 'cid', server_url: '', user_id: 1, state: 'pending', payload: {}, session: { exercises: [] }, queued_at: '2026-12-21T17:10:00Z' } as never] })
  useFinished.getState().set(finishedOf(session as never, Date.parse(session.started_at) + 600_000, { week: [], first: true, bests: null }))
  await render(<FinishScreen />)
  expect(screen.getByText('Saved on this phone. It will upload when your server is reachable.')).toBeTruthy()
  expect(screen.queryByText('Saved on this phone.')).toBeNull()
  await act(async () => { useFinished.getState().clear() })
})

it('the experience question', async () => {
  await render(<TrainingStep step={2} total={5} days={3} experience={null} onDays={() => {}} onExperience={() => {}} error={null} onContinue={() => {}} onSkip={() => {}} onRetry={() => {}} />)
  expect(screen.getByText('6 months to 2 years')).toBeTruthy()
})
