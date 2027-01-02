import { fireEvent, render, screen } from '@testing-library/react-native'
import type { Next } from '@lyftr/shared/src/pro/goals/next'
import { MASCOT_GEAR } from '../mascot/gear.generated'
import { After } from './After'
import { GoalScreen } from './GoalScreen'
import { useGoalStore } from './store'

let mockNext: Next
jest.mock('expo-router', () => ({ router: { push: jest.fn(), canGoBack: () => true, back: jest.fn() }, Redirect: () => null, useFocusEffect: () => {}, useIsFocused: () => true }))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
jest.mock('../../shop', () => ({ ...jest.requireActual('../../shop'), useAccess: () => ({ shop: true, pro: false, record: null }) }))
jest.mock('./climbArt', () => ({ ...jest.requireActual('./climbArt'), useWarmClimb: () => {} }))
jest.mock('./data', () => ({
  ...jest.requireActual('./data'),
  useGoalData: () => {
    const kept = require('./store').useGoalStore()
    return { ...kept, ready: true, state: kept.states.pushups, next: mockNext, workouts: [], earned: { plates: [], gear: ['belt', 'medal'] }, today: '2026-03-20' }
  },
}))

const free = (open: boolean) => ({ open, ...(open && { until: '2026-03-27' }) }) as Next['free']
const session = (up: boolean, open = false) => ({ kind: 'session', step: 4, blocks: [], suggestions: up ? [{ code: 'move_up', to: 5 }] : [], free: free(open) }) as unknown as Next
const reached = { kind: 'reached', free: free(false) } as Next

const done = jest.fn()
const show = () => render(<After gear="belt" onDone={done} />)

beforeEach(() => {
  jest.clearAllMocks()
  useGoalStore.setState({
    owner: 'me', ready: true, current: 'pushups', told: [], worn: ['belt'], showGear: true, stood: {}, walked: {}, aim: 4, freeTold: false,
    states: { pushups: { goal: 'pushups', began: '2026-03-01', start: 1, moves: [], sessions: [] } },
  })
})

it('a thing earned has its page, and counts as told once that is seen', async () => {
  mockNext = session(false)
  await show()
  expect(screen.getByTestId('goal-earned')).toBeTruthy()
  expect(useGoalStore.getState().told).toEqual(['belt'])
  expect(done).not.toHaveBeenCalled()
})

it.each([['a step passed', () => session(true)], ['the goal reached', () => reached]])('%s goes first: no other page, and the thing earned waits', async (_, next) => {
  mockNext = next()
  await show()
  expect(done).toHaveBeenCalledTimes(1)
  expect(screen.queryByTestId('goal-earned')).toBeNull()
  expect(useGoalStore.getState().told).toEqual([])
})

it('only the free week is said before a step passed', async () => {
  mockNext = session(true, true)
  await show()
  expect(done).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByText('Continue'))
  expect(done).toHaveBeenCalledTimes(1)
  expect(useGoalStore.getState().freeTold).toBe(true)
})

it('the free week is not called started on its last day', async () => {
  mockNext = { ...session(true, true), free: { open: true, until: '2026-03-20' } } as Next
  await show()
  expect(done).toHaveBeenCalledTimes(1)
})

it('the goal reached: he wears the medal there, and keeps it on', async () => {
  mockNext = reached
  await render(<GoalScreen />)
  expect(screen.getByTestId('goal-reached')).toBeTruthy()
  expect(screen.getAllByTestId(/^mascot-gear-\d+$/, { includeHiddenElements: true }).map((p) => p.props.source)).toEqual([MASCOT_GEAR.poses.buddy.medal])
  await fireEvent.press(screen.getByText('Back to the climb'))
  expect(useGoalStore.getState()).toMatchObject({ worn: ['medal'], told: ['medal'], stood: { pushups: 8 } })
})
