import { createClient } from '../client'
import { createMemoryStorage } from '../testing/memoryStorage'
import {
  exercisePage, stampFood, stampWeight, stampWorkout, stampWorkoutInfo,
  EXERCISE_HISTORY_LIMIT, FOOD_HISTORY_DAYS, FOOD_SEARCH_LIMIT,
} from './stamp'

// What a phone backend makes of a call's arguments is what the server is sent for the same ones.
const client = createClient(createMemoryStorage())
const sent: { data?: unknown; params?: unknown }[] = []
client.api.defaults.adapter = async (config) => {
  sent.push({ data: config.data ? JSON.parse(config.data as string) : undefined, params: config.params })
  return { data: { data: {} }, status: 200, statusText: 'OK', headers: {}, config }
}
const wire = (value: unknown) => JSON.parse(JSON.stringify(value))

beforeAll(() => jest.useFakeTimers({ now: new Date('2026-07-01T03:30:00Z'), doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] }))
afterAll(() => jest.useRealTimers())
beforeEach(() => { sent.length = 0 })

const at = '2026-01-15T23:30:00Z'
const workouts: { name?: string; notes?: string; started_at?: string; tz_offset_minutes?: number }[] = [
  { name: 'A', started_at: at },
  { name: 'B', started_at: at, tz_offset_minutes: 540 },
  // Named and undefined: a row from before the column, resent by the edit screen.
  { name: 'C', started_at: at, tz_offset_minutes: undefined },
  { name: 'D' },
]

it.each(workouts)('a saved or edited workout: %j', async (data) => {
  await client.workoutAPI.create(data)
  await client.workoutAPI.update(1, data)
  expect(sent.map((r) => r.data)).toEqual([wire(stampWorkout(data)), wire(stampWorkout(data))])
})

it.each(workouts.concat({ notes: 'n' }))('one part of a finished workout: %j', async (data) => {
  await client.workoutAPI.updateInfo(1, data)
  expect(sent[0].data).toEqual(wire(stampWorkoutInfo(data)))
})

it.each([
  { weight: 80 }, { weight: 80, logged_at: at }, { weight: 80, logged_at: at, logged_on: '2026-01-02' },
])('a weigh-in: %j', async (data) => {
  await client.weightAPI.log(data)
  await client.weightAPI.update(1, data)
  expect(sent.map((r) => r.data)).toEqual([wire(stampWeight(data)), wire(stampWeight(data))])
})

it.each([
  { name: 'Oats' }, { name: 'Oats', logged_at: at }, { name: 'Oats', logged_at: at, logged_on: '2026-01-02', tz_offset_minutes: 0 },
])('a food entry: %j', async (data) => {
  await client.foodAPI.log(data)
  await client.foodAPI.update(1, data)
  expect(sent.map((r) => r.data)).toEqual([wire(stampFood(data)), wire(stampFood(data))])
  expect(sent[0].data).toHaveProperty('logged_on')
  expect(sent[0].data).toHaveProperty('tz_offset_minutes')
})

it.each([undefined, {}, { q: 'row', limit: 10 }])('a page of exercises: %j', async (params) => {
  await client.exerciseAPI.list(params)
  expect(sent[0].params).toEqual(exercisePage(params))
})

it('the lengths a call leaves out', async () => {
  await client.exerciseAPI.getHistory(1)
  await client.foodAPI.history()
  await client.foodAPI.search('oats')
  expect(sent.map((r) => r.params)).toEqual([
    { limit: EXERCISE_HISTORY_LIMIT }, { days: FOOD_HISTORY_DAYS }, { q: 'oats', limit: FOOD_SEARCH_LIMIT },
  ])
  expect([exercisePage().limit, EXERCISE_HISTORY_LIMIT, FOOD_HISTORY_DAYS, FOOD_SEARCH_LIMIT]).toEqual([50, 20, 30, 20])
})
