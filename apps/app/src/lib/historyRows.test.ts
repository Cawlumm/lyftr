import type { Workout, WorkoutSummary } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { client } from './lyftr'
import { readRange } from './historyRows'

const day = (i: number) => new Date(Date.UTC(2026, 11, 22) - i * 86_400_000).toISOString().slice(0, 10)
const summary = (i: number) => ({ id: i + 1, name: 'Push', day: day(i), duration: 1, exercises: [], volume_lbs: 0, bests: [] }) as unknown as WorkoutSummary
const whole = (i: number) => ({ id: i + 1, name: 'Push', duration: 1, started_at: `${day(i)}T12:00:00Z`, tz_offset_minutes: 0, exercises: [] }) as unknown as Workout

afterEach(() => jest.restoreAllMocks())

// The calendar reads every month on screen at once: the oldest must not come back empty.
it('reads a long range to its end, a page at a time', async () => {
  const all = Array.from({ length: 450 }, (_, i) => summary(i))
  const asked = jest.spyOn(client.workoutAPI, 'summaries').mockImplementation(async (p) => all.slice(p?.offset ?? 0, (p?.offset ?? 0) + (p?.limit ?? 50)))
  const rows = await readRange(day(449), day(0))
  expect(rows).toHaveLength(450)
  expect(asked).toHaveBeenCalledTimes(2)
})

it('pages an older server back as far as the range begins, and no further', async () => {
  jest.spyOn(client.workoutAPI, 'summaries').mockRejectedValue({ response: { status: 404 } })
  const all = Array.from({ length: 400 }, (_, i) => whole(i))
  const asked = jest.spyOn(client.workoutAPI, 'list').mockImplementation(async (p) => all.slice(p?.offset ?? 0, (p?.offset ?? 0) + (p?.limit ?? 20)))
  const rows = await readRange(day(149), day(0))
  expect(rows).toHaveLength(150)
  expect(asked).toHaveBeenCalledTimes(2)
})
