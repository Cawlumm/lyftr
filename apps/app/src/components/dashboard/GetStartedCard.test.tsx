import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import type { DailyStats, WeightLog, Workout } from '@lyftr/shared'
import { GetStartedCard, isFirstRun } from './GetStartedCard'

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

const EMPTY_FOOD = {
  date: '', total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0, total_fiber: 0, workout_count: 0,
} as DailyStats
const base = { workouts: [] as Workout[], food: EMPTY_FOOD, weightLogs: [] as WeightLog[], foodMissing: false, weightMissing: false, pendingCount: 0, hasSession: false }

describe('isFirstRun', () => {
  it('is true only when there is no workout, no food today and no weight entry', () => {
    expect(isFirstRun(base)).toBe(true)
  })

  it('goes false as soon as any one signal has data', () => {
    expect(isFirstRun({ ...base, workouts: [{ id: 1 } as Workout] })).toBe(false)
    expect(isFirstRun({ ...base, food: { ...EMPTY_FOOD, total_calories: 200 } })).toBe(false)
    expect(isFirstRun({ ...base, food: { ...EMPTY_FOOD, total_protein: 5 } })).toBe(false)
    expect(isFirstRun({ ...base, weightLogs: [{ id: 1 } as WeightLog] })).toBe(false)
  })

  it('is false with a queued upload or a live session', () => {
    expect(isFirstRun({ ...base, pendingCount: 1 })).toBe(false)
    expect(isFirstRun({ ...base, hasSession: true })).toBe(false)
  })

  it('does not claim an empty account from a read that failed', () => {
    expect(isFirstRun({ ...base, foodMissing: true })).toBe(false)
    expect(isFirstRun({ ...base, weightMissing: true })).toBe(false)
  })
})

describe('GetStartedCard', () => {
  beforeEach(() => jest.clearAllMocks())

  it('shows the three rows', async () => {
    await render(<GetStartedCard onLogWeight={() => {}} />)
    expect(screen.getByText('Get started')).toBeTruthy()
    expect(screen.getByText('Three quick ways to begin.')).toBeTruthy()
    for (const title of ['Start your first workout', 'Pick a program', "Log today's weight"]) {
      expect(screen.getByText(title)).toBeTruthy()
    }
    expect(screen.getAllByRole('button')).toHaveLength(3)
  })

  it('sends the first two rows to their screens', async () => {
    await render(<GetStartedCard onLogWeight={() => {}} />)
    await fireEvent.press(screen.getByText('Start your first workout'))
    expect(router.navigate).toHaveBeenLastCalledWith('/workouts/start')
    await fireEvent.press(screen.getByText('Pick a program'))
    expect(router.navigate).toHaveBeenLastCalledWith('/programs')
  })

  it('opens the weigh-in sheet from the third row, without navigating', async () => {
    const onLogWeight = jest.fn()
    await render(<GetStartedCard onLogWeight={onLogWeight} />)
    await fireEvent.press(screen.getByText("Log today's weight"))
    expect(onLogWeight).toHaveBeenCalledTimes(1)
    expect(router.navigate).not.toHaveBeenCalled()
  })
})
