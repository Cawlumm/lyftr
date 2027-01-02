import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { Pressable, Text } from 'react-native'
import { i18n } from '@lyftr/shared'
import type { Finished } from '../../lib/finished'
import { client, useAuthStore } from '../../lib/lyftr'
import { useFinishPopup } from './popup'
import { useGoalStore } from './store'

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

let mockInfo: { year_review: boolean } | null = null
jest.mock('../../lib/lyftr', () => ({ ...jest.requireActual('../../lib/lyftr'), useServerInfo: () => mockInfo }))

const workout = (n: number) => ({ id: n, started_at: `2026-03-0${n}T10:00:00Z`, tz_offset_minutes: 0, exercises: [] })
const finish = (share: 'all' | 'some' = 'all', suggestions = 0) => ({ first: false, recap: { share }, ...(suggestions && { progression: { count: suggestions } }) }) as unknown as Finished
const leave = jest.fn()

function Done({ share, suggestions }: { share?: 'all' | 'some'; suggestions?: number }) {
  const popup = useFinishPopup(finish(share, suggestions), leave)
  return (
    <>
      <Pressable onPress={() => { if (!popup.ask()) leave() }}><Text>Done</Text></Pressable>
      {popup.sheet}
    </>
  )
}

const finishWorkout = async (share?: 'all' | 'some', suggestions?: number) => {
  await render(<Done share={share} suggestions={suggestions} />)
  await act(async () => { await jest.advanceTimersByTimeAsync(100) })
  await fireEvent.press(screen.getByText('Done'))
}
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(1000) })

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-03-20T17:00:00Z') })
  jest.clearAllMocks()
  await mockAsyncStorage.clear()
  await i18n.changeLanguage('en')
  useAuthStore.setState({ isAuthenticated: true, user: { id: 1 } as never })
  useGoalStore.setState({ owner: null })
  mockInfo = null
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([workout(1), workout(2), workout(3)] as never)
})
afterEach(() => { jest.useRealTimers() })

it('asks after the third workout, counts as shown, and an answer opens the questions with it', async () => {
  await finishWorkout()
  expect(screen.getByText('How many push-ups can you do on the floor?')).toBeTruthy()
  expect(useGoalStore.getState().entry.popup).toBe('2026-03-20')
  expect(leave).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('radio', { name: '10 or more' }))
  await settle()
  expect(useGoalStore.getState().intro).toEqual({ goal: 'pushups', page: 'why', answers: ['five_or_more'], asked: true })
  expect(leave).toHaveBeenCalledTimes(1)
  expect(router.push).toHaveBeenCalledWith('/goal-start?goal=pushups')
})

it('"Not now" leaves, puts Home\'s invitation away, and it is never asked again', async () => {
  await finishWorkout()
  await fireEvent.press(screen.getByRole('button', { name: 'Not now' }))
  await settle()
  expect(useGoalStore.getState().entry).toMatchObject({ away: true, popup: '2026-03-20' })
  expect(leave).toHaveBeenCalledTimes(1)
  expect(router.push).not.toHaveBeenCalled()
  await screen.unmount()
  await finishWorkout()
  expect(screen.queryByTestId('goal-popup')).toBeNull()
  expect(leave).toHaveBeenCalledTimes(2)
})

it('stays away after a workout stopped early', async () => {
  await finishWorkout('some')
  expect(screen.queryByTestId('goal-popup')).toBeNull()
  expect(leave).toHaveBeenCalledTimes(1)
  expect(useGoalStore.getState().entry.popup).toBeUndefined()
})

it('stands back once for a plan\'s weights to check, and comes at the next workout', async () => {
  await finishWorkout('all', 2)
  expect(screen.queryByTestId('goal-popup')).toBeNull()
  expect(leave).toHaveBeenCalledTimes(1)
  await screen.unmount()
  await finishWorkout('all', 2)
  expect(screen.getByTestId('goal-popup')).toBeTruthy()
})

it('in December the year review has the first turn, and the pop-up the next one', async () => {
  jest.setSystemTime(new Date('2026-12-28T17:00:00Z'))
  mockInfo = { year_review: true }
  await finishWorkout()
  expect(screen.queryByTestId('goal-popup')).toBeNull()
  expect(useGoalStore.getState().entry).toEqual({ waited: true })
  await screen.unmount()
  await finishWorkout()
  expect(screen.getByTestId('goal-popup')).toBeTruthy()
})
