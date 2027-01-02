import { act, render } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import { useFinished } from '../lib/finished'
import { useTrainingHistory, useWorkoutSession } from '../lib/lyftr'
import { resetTabToRoot } from '../lib/tabStacks'

const mockDispatch = jest.fn()
const mockNavigation = { getParent: () => ({ dispatch: mockDispatch }) }
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
  usePathname: () => '/',
  useNavigation: () => mockNavigation,
  useIsFocused: () => false,
}))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
}))

const start = () => useWorkoutSession.getState().startSession('Day', [], 5, 1, { day_name: 'Day', next_day_name: null })
const finishFirst = () => act(async () => {
  useFinished.getState().set({ recap: { exercises: 1, sets: 1, planned: 1, minutes: 1, share: 'all', missed: false }, first: true, name: 'Day', day: '2026-12-21', nextDayName: null, weighted: false, clientId: null, bests: null, plates: [], week: [], trained: null, weeksHeld: null })
  useWorkoutSession.setState({ session: null })
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  useTrainingHistory.setState({ finished: 0 })
  start()
})
afterEach(async () => {
  await act(async () => { useWorkoutSession.setState({ session: null }); useFinished.getState().clear() })
  mockDispatch.mockClear()
})

// The tab is marked as linked to on mount; only the reset is of interest.
const resets = () => mockDispatch.mock.calls.filter(([a]) => a.type === resetTabToRoot('workouts').type)

describe('the workout under a first workout\'s finish page', () => {
  it('keeps the tab as it is while that page is up, and goes back to the list when it is left', async () => {
    await render(<ActiveWorkout />)
    await finishFirst()
    expect(resets()).toHaveLength(0)
    await act(async () => useFinished.getState().clear())
    expect(resets()).toEqual([[resetTabToRoot('workouts')]])
  })

  it('a workout discarded with no finish page leaves the tab alone', async () => {
    await render(<ActiveWorkout />)
    await act(async () => useWorkoutSession.setState({ session: null }))
    expect(resets()).toHaveLength(0)
  })
})
