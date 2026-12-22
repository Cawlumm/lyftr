import { act, render } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { preloadFirstFinish } from '../../lib/preloadRoutes'
import { useTrainingHistory, useWorkoutSession } from '../../lib/lyftr'
import { WorkoutSessionLayer } from './WorkoutSessionLayer'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('../../lib/preloadRoutes', () => ({ preloadFirstFinish: jest.fn() }))
jest.mock('../../lib/keepAwake', () => ({ useSessionKeepAwake: () => false }))
jest.mock('./SessionPill', () => ({ SessionPill: () => null }))
jest.mock('./KeepAwakeNotice', () => ({ KeepAwakeNotice: () => null, publishKeepAwake: () => {} }))

const start = (finished: number) => {
  useTrainingHistory.setState({ finished })
  useWorkoutSession.getState().startSession('Day', [{
    exercise_id: 1, exercise: { id: 1, name: 'Row' }, notes: '',
    sets: [1, 2].map((n) => ({ set_number: n, target_reps: 8, target_weight: 0, actual_reps: 8, actual_weight: 0, completed: false })),
  }] as never, 5, 1, { day_name: 'Day', next_day_name: null })
}

beforeEach(() => jest.clearAllMocks())
afterEach(async () => { await act(async () => useWorkoutSession.setState({ session: null })) })

describe('the finish screen\'s pictures', () => {
  it('are asked for at the first ticked set of a first workout, not when it starts', async () => {
    await render(<WorkoutSessionLayer />)
    await act(async () => start(0))
    expect(preloadFirstFinish).not.toHaveBeenCalled()
    await act(async () => useWorkoutSession.getState().completeSet(0, 0))
    expect(preloadFirstFinish).toHaveBeenCalledTimes(1)
    await act(async () => useWorkoutSession.getState().completeSet(0, 1))
    expect(preloadFirstFinish).toHaveBeenCalledTimes(1)
  })

  it('are not asked for after the first workout', async () => {
    await render(<WorkoutSessionLayer />)
    await act(async () => start(3))
    await act(async () => useWorkoutSession.getState().completeSet(0, 0))
    expect(preloadFirstFinish).not.toHaveBeenCalled()
  })
})
