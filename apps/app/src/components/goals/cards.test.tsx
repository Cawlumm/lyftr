import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { i18n, type Exercise } from '@lyftr/shared'
import { client, useAuthStore } from '../../lib/lyftr'
import { markProShown, useProShownStore } from '../../lib/proShown'
import { shopAccount } from '../../shop'
import { setTrySettings } from '../../shop/trySettings'
import { ExerciseCard, TrainCard, useHomeGoal } from './cards'
import { loadGoals, useGoalStore } from './store'

jest.mock('expo-router', () => {
  const { useEffect } = require('react')
  return { router: { push: jest.fn() }, useFocusEffect: (run: () => void) => useEffect(run, [run]) }
})
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

function HomeGoal({ busy = false }: { busy?: boolean }) {
  return <>{useHomeGoal({ dayOff: false, busy }).strip}</>
}
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(100) })
const incline = { id: 1, name: 'Incline Push-Up' } as Exercise

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-03-20T17:00:00Z') })
  jest.clearAllMocks()
  await mockAsyncStorage.clear()
  await i18n.changeLanguage('en')
  useAuthStore.setState({ isAuthenticated: true, user: { id: 1 } as never })
  useGoalStore.setState({ owner: null })
  useProShownStore.setState({ account: null, day: null })
  await loadGoals()
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([{ id: 1, started_at: '2026-03-01T10:00:00Z', tz_offset_minutes: 0, exercises: [] }] as never)
})
afterEach(() => { jest.useRealTimers() })

it('invites on Home, counts the day, and the cross puts it away', async () => {
  await render(<HomeGoal />)
  await settle()
  expect(screen.getByText('Work up to 10 push-ups')).toBeTruthy()
  expect(useGoalStore.getState().entry.seen).toEqual(['2026-03-20'])
  await fireEvent.press(screen.getByRole('button', { name: 'Put away' }))
  expect(screen.queryByText('Work up to 10 push-ups')).toBeNull()
})

describe('on the day the Pro page came by itself', () => {
  const invited = () => screen.queryByTestId('goal-home') !== null
  const look = async () => { const view = await render(<HomeGoal />); await settle(); const is = invited(); await view.unmount(); return is }

  it('Home does not invite, also after a restart, and does from the next day on', async () => {
    // Ten minutes before the person's own midnight.
    jest.setSystemTime(new Date(2026, 2, 20, 23, 50))
    markProShown(shopAccount()!)
    expect(await look()).toBe(false)
    // The day is not one of the ten it is seen.
    expect(useGoalStore.getState().entry.seen ?? []).toEqual([])
    useProShownStore.setState({ account: null, day: null })
    expect(await look()).toBe(false)
    jest.setSystemTime(new Date(2026, 2, 21, 0, 10))
    expect(await look()).toBe(true)
    expect(useGoalStore.getState().entry.seen).toEqual(['2026-03-21'])
  })

  it('takes the invitation away from a Home that is already drawn behind it', async () => {
    await render(<HomeGoal />)
    await settle()
    expect(invited()).toBe(true)
    await act(async () => markProShown(shopAccount()!))
    expect(invited()).toBe(false)
  })

  it('is that account\'s day only', async () => {
    markProShown('somebody else')
    expect(await look()).toBe(true)
  })
})

it('a tap opens the questions and starts the ten days afresh', async () => {
  await render(<HomeGoal />)
  await settle()
  await fireEvent.press(screen.getByTestId('goal-home'))
  expect(router.push).toHaveBeenCalledWith('/goal-start?goal=pushups')
  expect(useGoalStore.getState().entry).toMatchObject({ opened: true, seen: [] })
})

it('the try page switch hides Home, Train and the exercise page', async () => {
  await act(async () => { await setTrySettings({ goals: false }) })
  await render(<><HomeGoal /><TrainCard /><ExerciseCard exercise={incline} /></>)
  await settle()
  expect(screen.toJSON()).toBeNull()
  await act(async () => { await setTrySettings({ goals: true }) })
  await settle()
  expect(screen.getByTestId('goal-home')).toBeTruthy()
  expect(screen.getByTestId('goal-train-card')).toBeTruthy()
  expect(screen.getByTestId('goal-exercise')).toBeTruthy()
})
