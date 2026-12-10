import { mergePendingFood, mergePendingWeights } from './pendingLogs'
import type { DailyStats, FoodLog, LogOutboxEntry, WeightLog } from '../types'

const SERVER = 'https://lyftr.example'
const stats: DailyStats = { date: '2026-12-01', total_calories: 500, total_protein: 20, total_carbs: 50, total_fat: 10, total_fiber: 5, workout_count: 0 }

const food = (id: string, day = '2026-12-01', over: Partial<LogOutboxEntry> = {}, calories = 300): LogOutboxEntry => ({
  kind: 'food.log', client_id: id, user_id: 1, server_url: SERVER,
  payload: { name: 'Oats', meal: 'breakfast', calories, protein: 10, logged_at: `${day}T12:00:00Z`, logged_on: day, client_id: id },
  queued_at: '2026-12-01T12:00:00Z', attempts: 0, state: 'pending', ...over,
} as LogOutboxEntry)

const weightEntry = (id: string, day: string, over: Partial<LogOutboxEntry> = {}): LogOutboxEntry => ({
  kind: 'weight.log', client_id: id, user_id: 1, server_url: SERVER,
  payload: { weight: 180, logged_at: `${day}T12:00:00Z`, logged_on: day, client_id: id },
  queued_at: '2026-12-01T12:00:00Z', attempts: 0, state: 'pending', ...over,
} as LogOutboxEntry)

describe('mergePendingFood', () => {
  it('counts a pending entry in the day', () => {
    const r = mergePendingFood([], stats, [food('a')], '2026-12-01', SERVER, 1)
    expect(r.pending.map(e => e.client_id)).toEqual(['a'])
    expect(r.stats).toMatchObject({ total_calories: 800, total_protein: 30, total_carbs: 50 })
  })

  it('a pending entry already on the server is not counted twice', () => {
    const logs = [{ id: 1, client_id: 'a' }] as FoodLog[]
    const r = mergePendingFood(logs, stats, [food('a')], '2026-12-01', SERVER, 1)
    expect(r.pending).toEqual([])
    expect(r.stats).toBe(stats)
  })

  it('a rejected entry is shown and not counted', () => {
    const r = mergePendingFood([], stats, [food('a', '2026-12-01', { state: 'rejected' })], '2026-12-01', SERVER, 1)
    expect(r.pending).toHaveLength(1)
    expect(r.stats?.total_calories).toBe(500)
  })

  it("another day's or server's entry is left out", () => {
    const entries = [food('d', '2026-12-02'), food('s', '2026-12-01', { server_url: 'https://other' }), food('u', '2026-12-01', { user_id: 2 }), weightEntry('w', '2026-12-01')]
    const r = mergePendingFood([], stats, entries, '2026-12-01', SERVER, 1)
    expect(r.pending).toEqual([])
    expect(r.stats?.total_calories).toBe(500)
  })

  it("another user's entry is left out", () => {
    const r = mergePendingFood([], stats, [food('u', '2026-12-01', { user_id: 2 })], '2026-12-01', SERVER, 1)
    expect(r.pending).toEqual([])
    expect(r.stats?.total_calories).toBe(500)
  })

  it('leaves null stats alone', () => {
    expect(mergePendingFood([], null, [food('a')], '2026-12-01', SERVER, 1).stats).toBeNull()
  })
})

describe('mergePendingWeights', () => {
  const logs = [{ id: 1, weight: 181, logged_on: '2026-12-01' }, { id: 2, weight: 182, logged_on: '2026-11-30' }] as WeightLog[]

  it('a pending weight hides the same day\'s server row', () => {
    const r = mergePendingWeights(logs, [weightEntry('a', '2026-12-01')], SERVER, 1)
    expect(r.pending).toHaveLength(1)
    expect(r.logs.map(l => l.id)).toEqual([2])
  })

  it("another user's entry is left out", () => {
    const r = mergePendingWeights(logs, [weightEntry('u', '2026-12-01', { user_id: 2 })], SERVER, 1)
    expect(r.pending).toEqual([])
    expect(r.logs).toHaveLength(2)
  })

  it('a rejected weight is shown and hides nothing', () => {
    const r = mergePendingWeights(logs, [weightEntry('a', '2026-12-01', { state: 'rejected' })], SERVER, 1)
    expect(r.pending).toHaveLength(1)
    expect(r.logs).toHaveLength(2)
  })

  it('an entry already on the server is dropped, and other servers are left out', () => {
    const served = [{ id: 1, weight: 180, logged_on: '2026-12-01', client_id: 'a' }] as WeightLog[]
    const r = mergePendingWeights(served, [weightEntry('a', '2026-12-01'), weightEntry('b', '2026-12-02', { server_url: 'https://other' })], SERVER, 1)
    expect(r.pending).toEqual([])
    expect(r.logs).toHaveLength(1)
  })
})
