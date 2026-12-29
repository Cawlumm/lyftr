import file from './cases/foodDiary.json'
import { runFoodSteps, type FoodStep } from './cases/foodSteps'
import { runCases, type CaseFile } from './cases/runner'
import { foodByDay, foodHistory, foodStats, logFood, updateFood, type FoodRow } from './foodDiary'

runCases(file as unknown as CaseFile<{ actions: FoodStep[] }, unknown>, runFoodSteps)

const NOW = '2026-03-01T12:00:00Z'
const entry = (over: Partial<FoodRow> = {}): FoodRow => ({
  id: 1, name: 'Oats', meal: 'breakfast', calories: 100, protein: 0, carbs: 0, fat: 0, servings: 1,
  logged_at: '2026-03-01T23:30:00Z', logged_on: '2026-03-01', ...over,
})

it('files an entry that names no day under its own local day, not the reader\'s', () => {
  const day = (tz_offset_minutes: number) => {
    const done = logFood([], [], new Set(), { name: 'Oats', meal: 'lunch', logged_at: '2026-03-01T11:30:00Z', tz_offset_minutes }, 1, 1, NOW)
    return 'log' in done ? done.log.logged_on : done.code
  }
  expect(day(-720)).toBe('2026-02-28')
  expect(day(0)).toBe('2026-03-01')
  expect(day(840)).toBe('2026-03-02')
})

it('reads a row without a day by its instant', () => {
  expect(foodByDay([entry({ logged_on: '' })], '2026-03-01')).toHaveLength(1)
})

it('keeps when the row was made and takes now for an entry without a time', () => {
  const done = updateFood([entry({ created_at: '2026-02-01T00:00:00Z' })], [], 1, { name: 'Oats', meal: 'lunch', tz_offset_minutes: 0 }, 1, NOW)
  expect('log' in done && [done.log.created_at, done.log.logged_at, done.log.logged_on])
    .toEqual(['2026-02-01T00:00:00Z', NOW, '2026-03-01'])
})

it('goes back 30 days unless the call asks for 1 to 365', () => {
  const rows = [entry({ id: 1, logged_on: '2026-01-30' }), entry({ id: 2, logged_on: '2025-03-01' })]
  expect(foodHistory(rows, '2026-03-01')).toHaveLength(1)
  expect(foodHistory(rows, '2026-03-01', 365)).toHaveLength(2)
  expect(foodHistory(rows, '2026-03-01', 366)).toHaveLength(1)
  expect(foodHistory(rows, '2026-03-01', 29)).toHaveLength(0)
})

it('changes nothing it is given', () => {
  const rows = Object.freeze([Object.freeze(entry({ id: 2 })), Object.freeze(entry({ id: 1, logged_at: '2026-03-01T01:00:00Z' }))])
  expect(foodByDay(rows, '2026-03-01').map((r) => r.id)).toEqual([1, 2])
  expect(rows.map((r) => r.id)).toEqual([2, 1])
})

it('files a moved entry that names no day under its own local day', () => {
  const day = (tz_offset_minutes: number) => {
    const req = { name: 'Oats', meal: 'lunch' as const, logged_at: '2026-03-01T11:30:00Z', tz_offset_minutes }
    const done = updateFood([entry()], [], 1, req, 1, NOW)
    return 'log' in done ? done.log.logged_on : done.code
  }
  expect(day(-720)).toBe('2026-02-28')
  expect(day(840)).toBe('2026-03-02')
})

it('keeps the offset of an unmoved entry whose time is finer than a millisecond', () => {
  const held = entry({ logged_at: '2026-03-01T08:00:00.123456Z', tz_offset_minutes: 540 })
  const req = { name: 'Oats', meal: 'lunch' as const, logged_at: held.logged_at, logged_on: held.logged_on, tz_offset_minutes: -300 }
  const done = updateFood([held], [], 1, req, 1, NOW)
  expect('log' in done && done.log.tz_offset_minutes).toBe(540)
})

it.each(['', 'soon', '2026-03-01', '2026-02-30T08:00:00Z', '2026-03-01T24:00:00Z', '2026-03-01 08:00:00Z'])(
  'refuses the time %j as the server does', (logged_at) => {
    const req = { name: 'Oats', meal: 'lunch' as const, logged_at }
    expect(logFood([], [], new Set(), req, 1, 1, NOW)).toEqual({ status: 400, code: 'BODY_UNREADABLE' })
    expect(updateFood([], [], 1, req, 1, NOW)).toEqual({ status: 400, code: 'BODY_UNREADABLE' })
  })

it('adds up a day without rounding', () => {
  const rows = [entry({ id: 1, calories: 0.12 }), entry({ id: 2, calories: 0.13 })]
  expect(foodStats(rows, [], '2026-03-01').total_calories).toBe(0.25)
})
