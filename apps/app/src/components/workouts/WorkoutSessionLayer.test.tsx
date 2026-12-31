import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'
import { haptic } from '../../lib/haptics'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { preloadFinish } from '../../lib/preloadRoutes'
import { REST_KEY } from '@lyftr/shared'
import { useTrainingHistory, useWorkoutSession } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { RestStrip } from './gym/RestStrip'
import { WorkoutSessionLayer } from './WorkoutSessionLayer'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('../../lib/preloadRoutes', () => ({ preloadFinish: jest.fn(), preloadPlatePage: jest.fn() }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useRouter: () => ({}) }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('../../lib/keepAwake', () => ({ useSessionKeepAwake: () => false }))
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
    expect(preloadFinish).not.toHaveBeenCalled()
    await act(async () => useWorkoutSession.getState().completeSet(0, 0))
    expect(preloadFinish).toHaveBeenCalledTimes(1)
    await act(async () => useWorkoutSession.getState().completeSet(0, 1))
    expect(preloadFinish).toHaveBeenCalledTimes(1)
  })

  it('are asked for in every workout: each one ends on the page', async () => {
    await render(<WorkoutSessionLayer />)
    await act(async () => start(3))
    await act(async () => useWorkoutSession.getState().completeSet(0, 0))
    expect(preloadFinish).toHaveBeenCalledTimes(1)
  })
})

describe('a discarded workout', () => {
  it('is said at once, with the way back, over whatever page is open', async () => {
    await render(<WorkoutSessionLayer />)
    await act(async () => start(3))
    const session = useWorkoutSession.getState().session!
    await act(async () => { useWorkoutOutcome.getState().setOutcome({ kind: 'discarded', session }); useWorkoutSession.getState().cancelSession() })
    await act(async () => { await fireEvent.press(screen.getByText('Workout discarded')) })
    expect(useWorkoutSession.getState().session?.name).toBe('Day')
    expect(useWorkoutOutcome.getState().outcome).toBeNull()
  })
})

describe('a rest running out', () => {
  const state = () => useWorkoutSession.getState()
  let buzz: jest.SpyInstance
  let seen: ((s: string) => void) | undefined
  beforeEach(() => {
    jest.useFakeTimers()
    buzz = jest.spyOn(haptic, 'restOver').mockImplementation(() => {})
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      seen = listener as (s: string) => void
      return { remove: () => { seen = undefined } } as never
    })
  })
  afterEach(() => {
    AppState.currentState = 'active'
    state().clearRest()
    jest.restoreAllMocks()
    jest.useRealTimers()
  })
  // In steps, so the strip's interval is cleared between acts: the fake clock spins for ever on an
  // interval that clears itself from inside its own tick.
  const wait = async (ms: number) => { for (let at = 0; at < ms; at += 100) await act(async () => { jest.advanceTimersByTime(100) }) }

  it('buzzes once and is gone six seconds later', async () => {
    await render(<WorkoutSessionLayer />)
    await act(async () => { start(3); state().startRest(10, 0, 0) })
    await wait(10_400)
    expect(buzz).toHaveBeenCalledTimes(1)
    await wait(5000)
    expect(state().restEndsAt).not.toBeNull()
    await wait(1600)
    expect(state().restEndsAt).toBeNull()
  })

  it('that ran out while the app was closed counts its six seconds from the workout screen', async () => {
    const layer = await render(<WorkoutSessionLayer />)
    await act(async () => { start(3); state().startRest(10, 0, 0) })
    const kept = await mockAsyncStorage.getItem(REST_KEY)
    await layer.unmount()
    await act(async () => { jest.setSystemTime(Date.now() + 60_000); await mockAsyncStorage.setItem(REST_KEY, kept!); await state().hydrate() })
    await render(<WorkoutSessionLayer />)
    await wait(30_000)
    expect(state().restEndsAt).not.toBeNull()
    await render(<RestStrip next={90} small={false} overWords="" announce={() => {}} />)
    await wait(5000)
    expect(screen.getByTestId('gym-rest-over')).toBeTruthy()
    await wait(1600)
    expect(state().restEndsAt).toBeNull()
    expect(buzz).not.toHaveBeenCalled()
  })

  it('that ran out while the app was away stays until it is seen, with no late buzz', async () => {
    await render(<WorkoutSessionLayer />)
    await act(async () => { start(3); state().startRest(10, 0, 0) })
    AppState.currentState = 'background'
    await wait(60_000)
    expect(buzz).not.toHaveBeenCalled()
    expect(state().restEndsAt).not.toBeNull()
    AppState.currentState = 'active'
    await act(async () => { seen?.('active') })
    await wait(5000)
    expect(state().restEndsAt).not.toBeNull()
    await wait(1600)
    expect(state().restEndsAt).toBeNull()
  })
})
