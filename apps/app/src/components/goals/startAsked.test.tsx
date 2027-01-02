import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { router } from 'expo-router'
import { useAuthStore, useWorkoutSession } from '../../lib/lyftr'
import { startGoalSession } from './session'
import { StartScreen } from './StartScreen'
import { setTrySettings } from '../../shop/trySettings'
import { forgetEntrances, loadGoals, useGoalStore } from './store'

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() }, Redirect: () => null, useLocalSearchParams: () => ({ goal: 'pushups' }), useFocusEffect: jest.fn() }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

beforeEach(async () => {
  jest.useFakeTimers()
  await i18n.changeLanguage('en')
  useAuthStore.setState({ isAuthenticated: true, user: { id: 1 } as never })
  await loadGoals()
})
afterEach(() => { jest.useRealTimers() })

const next = async (name: string) => {
  await fireEvent.press(screen.getByRole('radio', { name }))
  await act(async () => { await jest.advanceTimersByTimeAsync(1000) })
}

it('does not ask the floor question again after the pop-up, and keeps the answer', async () => {
  useGoalStore.setState({ intro: { goal: 'pushups', page: 'why', answers: ['a_few'], asked: true } })
  await render(<StartScreen />)
  await next('Just for fun')
  expect(useGoalStore.getState().intro).toEqual({ goal: 'pushups', page: 'days', answers: ['a_few'], asked: true })
})

it('asks it where nobody has yet', async () => {
  useGoalStore.setState({ intro: null })
  await render(<StartScreen />)
  await next('Just for fun')
  expect(useGoalStore.getState().intro?.page).toBe('much')
})

const PRICE = 'First week free, no card needed. After that, part of Pro.'

it('says the price on the first page, and none on a server of one\'s own', async () => {
  useGoalStore.setState({ intro: null })
  await render(<StartScreen />)
  expect(screen.getByText(PRICE)).toBeTruthy()
  await act(async () => { await setTrySettings({ ownServer: true }) })
  expect(screen.queryByText(PRICE)).toBeNull()
  await act(async () => { await setTrySettings({ ownServer: false }) })
})

it('can forget every way in', async () => {
  useGoalStore.setState({ entry: { popup: '2026-01-01', away: true, seen: ['2026-01-01'] } })
  await forgetEntrances()
  expect(useGoalStore.getState().entry).toEqual({})
})

it('goes on from the health page a goal kept before, which is gone', async () => {
  useGoalStore.setState({ intro: { goal: 'pushups', page: 'health', answers: [] }, hurt: '2026-03-20' } as never)
  await render(<StartScreen />)
  expect(screen.getByText('Where do you want to start?')).toBeTruthy()
})

describe('with a workout running', () => {
  const result = async () => {
    useGoalStore.setState({ intro: { goal: 'pushups', page: 'tries', answers: ['beginning'] }, states: {}, current: null })
    await render(<StartScreen />)
  }
  const start = async (name: string) => { await act(async () => { useWorkoutSession.getState().startSession(name, []) }); return useWorkoutSession.getState().session!.started_at }
  afterEach(async () => {
    await act(async () => { useWorkoutSession.setState({ session: null }) })
    useGoalStore.setState({ running: null, intro: null, states: {} })
  })

  it('offers the first session where nothing runs', async () => {
    await result()
    expect(screen.getByText('Start my first session')).toBeTruthy()
  })

  it.each([['another goal\'s session', true, '/goal-session'], ['an ordinary workout', false, '/workouts/active']])('%s: says what is running and goes on with it, and keeps the answers', async (_, goals, place) => {
    const started_at = await start('Pull-up, step 1')
    if (goals) useGoalStore.setState({ running: { goal: 'pullup', step: 1, started_at, blocks: [], last: {} } as never })
    await result()
    expect(screen.queryByText('Start my first session')).toBeNull()
    expect(screen.getByText('Pull-up, step 1 is running')).toBeTruthy()
    await fireEvent.press(screen.getByText('Back to your workout'))
    expect(router.push).toHaveBeenLastCalledWith(place)
    expect(useGoalStore.getState().intro).toMatchObject({ goal: 'pushups', answers: ['beginning'] })
    expect(useGoalStore.getState().states).toEqual({})
  })

  it('only the same goal\'s session is taken for the one asked for', async () => {
    const started_at = await start('Pull-up, step 1')
    useGoalStore.setState({ running: { goal: 'pullup', step: 1, started_at, blocks: [], last: {} } as never })
    const planned = { step: 1, blocks: [] } as never
    expect(await startGoalSession('pushups', planned, 'Push-up, step 1', [])).toBe('running')
    expect(await startGoalSession('pullup', planned, 'Pull-up, step 1', [])).toBe('session')
  })
})
