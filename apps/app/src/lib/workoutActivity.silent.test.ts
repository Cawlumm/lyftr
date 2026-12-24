// Android, Expo Go, iOS 16 and the web have no native half. For them the Live Activity must be
// nothing at all: nothing started, nothing listened to, nothing written.
jest.mock('../../modules/workout-activity', () => ({ WorkoutActivity: null }))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { startWorkoutActivity } from './workoutActivity'
import { startWorkoutActivity as onTheWeb } from './workoutActivity.web'
import { useWorkoutSession } from './lyftr'

describe('where there is no Live Activity', () => {
  it('nothing is started and nothing listens', () => {
    const store = jest.spyOn(useWorkoutSession, 'subscribe')
    expect(startWorkoutActivity()).toBeNull()
    expect(onTheWeb()).toBeNull()
    expect(store).not.toHaveBeenCalled()
  })

  it('a module that says it is not supported is the same as none', () => {
    jest.resetModules()
    const calls: string[] = []
    jest.doMock('../../modules/workout-activity', () => ({
      WorkoutActivity: { isSupported: () => false, readActions: () => calls.push('read'), publish: () => calls.push('publish'), end: () => calls.push('end'), addListener: () => calls.push('listen') },
    }))
    const { startWorkoutActivity: start } = jest.requireActual<typeof import('./workoutActivity')>('./workoutActivity')
    expect(start()).toBeNull()
    expect(calls).toEqual([])
  })
})
