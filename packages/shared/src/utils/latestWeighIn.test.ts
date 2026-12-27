import type { WeightLog, WeightOutboxEntry } from '../types'
import { latestWeighIn } from './pendingLogs'

const waiting = (day: string, weight: number, state = 'pending') =>
  ({ state, payload: { weight, logged_on: day, logged_at: `${day}T07:00:00.000Z` } }) as unknown as WeightOutboxEntry
const held = (day: string, weight: number) => ({ id: 3, weight, logged_on: day, logged_at: `${day}T07:00:00.000Z` }) as WeightLog

it('takes the newest day of what waits and what is saved, not the first in the queue', () => {
  expect(latestWeighIn([waiting('2026-05-04', 180), waiting('2026-05-05', 181)], held('2026-05-01', 190))?.weight).toBe(181)
  expect(latestWeighIn([waiting('2026-04-20', 175)], held('2026-05-05', 190))?.weight).toBe(190)
})

it('never takes a refused one, and lets a waiting one win its own day', () => {
  expect(latestWeighIn([waiting('2026-05-05', 500, 'rejected')], held('2026-05-05', 190))?.weight).toBe(190)
  expect(latestWeighIn([waiting('2026-05-05', 181)], held('2026-05-05', 190))).toMatchObject({ id: -1, weight: 181 })
})
