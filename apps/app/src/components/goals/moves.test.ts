import { addMove, useGoalStore } from './store'

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) }))
jest.mock('../../shop', () => ({ shopOwner: () => 'u@s' }))

it('marks the move of a new start test, and no other', () => {
  useGoalStore.setState({ states: { pushups: { goal: 'pushups', began: '2027-03-22', start: 1, moves: [], sessions: [] } } })
  addMove('pushups', 2)
  addMove('pushups', 6, true)
  const [accepted, retested] = useGoalStore.getState().states.pushups!.moves
  expect(accepted).not.toHaveProperty('test')
  expect(retested).toMatchObject({ to: 6, test: true })
})
