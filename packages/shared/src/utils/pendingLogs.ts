import { entryDay } from './dateUtils'
import type { DailyStats, FoodLog, LogOutboxEntry, WeightLog } from '../types'

// Queued weigh-ins and food logs, folded into what a list or a day total shows. Pure: the
// screen passes what the outbox holds and what the server answered.

const mine = (e: LogOutboxEntry, serverUrl: string, userId: number) =>
  e.server_url === serverUrl && e.user_id === userId

const onServer = (e: LogOutboxEntry, logs: { client_id?: string }[]) =>
  logs.some(l => l.client_id === e.client_id)

export interface PendingFood {
  // Entries for this day on this server not yet in the server's list, rejected ones included.
  pending: Extract<LogOutboxEntry, { kind: 'food.log' }>[]
  // Day totals with the still-waiting entries added; rejected ones are shown but not counted.
  stats: DailyStats | null
}

export function mergePendingFood(
  logs: FoodLog[],
  stats: DailyStats | null,
  entries: LogOutboxEntry[],
  day: string,
  serverUrl: string,
  userId: number,
): PendingFood {
  const pending = entries.filter((e): e is PendingFood['pending'][number] =>
    e.kind === 'food.log' && mine(e, serverUrl, userId) && e.payload.logged_on === day && !onServer(e, logs))
  const counted = pending.filter(e => e.state === 'pending')
  if (!stats || !counted.length) return { pending, stats }
  const sum = (field: string) => counted.reduce((n, e) => n + (Number(e.payload[field]) || 0), 0)
  return {
    pending,
    stats: {
      ...stats,
      total_calories: stats.total_calories + sum('calories'),
      total_protein: stats.total_protein + sum('protein'),
      total_carbs: stats.total_carbs + sum('carbs'),
      total_fat: stats.total_fat + sum('fat'),
      total_fiber: stats.total_fiber + sum('fiber'),
    },
  }
}

export interface PendingWeights {
  // Queued weigh-ins on this server not yet in the server's list, rejected ones included.
  pending: Extract<LogOutboxEntry, { kind: 'weight.log' }>[]
  // The server's rows, minus the days a waiting weigh-in is about to replace.
  logs: WeightLog[]
}

export function mergePendingWeights(
  logs: WeightLog[],
  entries: LogOutboxEntry[],
  serverUrl: string,
  userId: number,
): PendingWeights {
  const pending = entries.filter((e): e is PendingWeights['pending'][number] =>
    e.kind === 'weight.log' && mine(e, serverUrl, userId) && !onServer(e, logs))
  const replaced = new Set(pending.filter(e => e.state === 'pending').map(e => e.payload.logged_on))
  return { pending, logs: logs.filter(l => !replaced.has(l.logged_on)) }
}

// The weigh-in a page stands on: the newest day, then the newest time, over what waits and what the
// server holds (its newest first). A refused one is nobody's weight. A waiting one has id -1, and
// wins its own day, which it is about to replace.
export function latestWeighIn(pending: PendingWeights['pending'], saved: WeightLog | undefined): WeightLog | undefined {
  const waiting = pending.filter(e => e.state === 'pending').map(e => ({
    id: -1, weight: e.payload.weight, logged_at: e.payload.logged_at, logged_on: e.payload.logged_on,
  }) as WeightLog)
  const at = (l: WeightLog) => `${entryDay(l)} ${new Date(l.logged_at).toISOString()}`
  return waiting.reduce<WeightLog | undefined>(
    (best, l) => (!best || entryDay(l) > entryDay(best) || (best.id >= 0 && entryDay(l) === entryDay(best)) || at(l) > at(best) ? l : best),
    saved,
  )
}
