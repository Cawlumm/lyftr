import { renderHook } from '@testing-library/react-native'
import { editQueues, useAuthStore } from '../../lib/lyftr'
import * as data from './data'
import { useReminders } from './reminders'
import * as store from './store'
import { useGoalStore } from './store'

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ router: {}, usePathname: () => '/', useFocusEffect: () => {} }))
jest.mock('../../lib/notifications', () => ({ phoneNotifications: { supported: () => false } }))
jest.mock('../../shop', () => ({ shopOwner: () => 'u@s', useAccess: () => ({ pro: true }) }))

it('reads the workouts again as soon as one is changed or deleted', async () => {
  jest.useFakeTimers()
  const read = jest.spyOn(data, 'readWorkouts').mockResolvedValue()
  jest.spyOn(store, 'loadGoals').mockResolvedValue()
  useAuthStore.setState({ user: { id: 1 } as never })
  useGoalStore.setState({ ready: true, owner: 'u@s', current: 'pushups' })
  renderHook(() => useReminders(true, false))
  await jest.advanceTimersByTimeAsync(5000)
  read.mockClear()
  await editQueues.remove('workout', 7)
  await jest.advanceTimersByTimeAsync(1100)
  expect(read).toHaveBeenCalledTimes(1)
  jest.useRealTimers()
})
