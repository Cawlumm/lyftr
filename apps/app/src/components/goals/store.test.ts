import { settle, useGoalStore } from './store'

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) }))

const AT = '2026-03-20T10:00:00.000Z'

beforeEach(() => {
  useGoalStore.setState({
    states: { pushups: { goal: 'pushups', began: '2026-03-01', start: 3, moves: [], sessions: [{ started_at: AT, step: 2 }] } },
    running: { goal: 'pushups', step: 2, started_at: AT, blocks: [], last: {}, move: { to: 2, day: '2026-03-20' } },
  })
})

const moves = () => useGoalStore.getState().states.pushups!.moves

it('records no move for a session that was started and not finished', () => {
  settle([{ started_at: '2026-03-19T10:00:00.000Z' }])
  expect(moves()).toEqual([])
})

it('records the move once the workout is there, and only once', () => {
  settle([{ started_at: AT }])
  settle([{ started_at: AT }])
  expect(moves()).toMatchObject([{ at: AT, day: '2026-03-20', to: 2, n: 1, from: 3 }])
})
