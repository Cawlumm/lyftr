// Weigh-ins (backend/stores/weight.go): the list, the numbers above the chart, and one a day. The
// chart's own points are weightTrend.ts's. The answers both must give are in cases/weighIns.json:
// change a rule there first.

import './marker'
import type { WeightLog, WeightStats } from '../types'
import { addDays } from '../utils/dateUtils'
import { utcInstant } from './workoutDocs'

// The day the row was filed under; a row without one is read by its instant's UTC day.
const dayOf = (l: WeightLog): string => l.logged_on || l.logged_at.slice(0, 10)

const newestFirst = (a: WeightLog, b: WeightLog): number =>
  dayOf(b).localeCompare(dayOf(a)) || Date.parse(b.logged_at) - Date.parse(a.logged_at) || b.id - a.id

export interface WeighInFilter { from?: string; to?: string; limit?: number; offset?: number }

/** GET weight: newest first, 90 unless asked. */
export function weighIns(logs: readonly WeightLog[], { from, to, limit = 90, offset = 0 }: WeighInFilter = {}): WeightLog[] {
  const size = limit >= 1 && limit <= 1000 ? limit : 90
  const start = Math.max(0, offset)
  return logs
    .filter((l) => (!from || dayOf(l) >= from) && (!to || dayOf(l) <= to))
    .sort(newestFirst)
    .slice(start, start + size)
}

/** GET weight/stats. `today` is the reader's day, which the 7 and 30 days run back from. */
export function weightStats(logs: readonly WeightLog[], today: string): WeightStats {
  const sorted = [...logs].sort(newestFirst)
  const all = sorted.map((l) => l.weight)
  const changeSince = (days: number) => {
    const inside = sorted.filter((l) => dayOf(l) >= addDays(today, -days))
    return inside.length ? inside[0].weight - inside[inside.length - 1].weight : 0
  }
  return {
    latest: all[0] ?? 0,
    starting: all[all.length - 1] ?? 0,
    min: all.length ? all.reduce((a, b) => Math.min(a, b)) : 0,
    max: all.length ? all.reduce((a, b) => Math.max(a, b)) : 0,
    avg: all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0,
    total_entries: all.length,
    change_7d: changeSince(7),
    change_30d: changeSince(30),
  }
}

export interface WeighInRequest {
  weight: number
  notes?: string
  logged_at?: string
  logged_on?: string
  client_id?: string
}

/** What a save writes. `retired` are client ids that must never make a row again. */
export interface SavedWeighIn {
  status: 200 | 201
  log: WeightLog
  /** Ids of the other rows of the day, to be deleted. */
  removed: number[]
  retired: string[]
}

export type WeighInRefusal = { status: 404 | 410; code: 'ENTRY_NOT_FOUND' | 'ENTRY_DELETED' }

const written = (req: WeighInRequest, day: string, now: string) => ({
  weight: req.weight,
  ...(req.notes ? { notes: req.notes } : {}),
  logged_at: utcInstant(req.logged_at || now),
  logged_on: day,
})

const retiredBy = (rows: readonly WeightLog[], kept?: string): string[] =>
  rows.flatMap((l) => (l.client_id && l.client_id !== kept ? [l.client_id] : []))

/**
 * POST weight. `day` is what the request files it under, `newId` the number a new row would take,
 * `deleted` the client ids retired so far. A second save for a day takes over that day's row.
 */
export function logWeight(
  logs: readonly WeightLog[], deleted: ReadonlySet<string>, req: WeighInRequest, day: string, newId: number, now: string,
): SavedWeighIn | WeighInRefusal {
  if (req.client_id) {
    const same = logs.find((l) => l.client_id === req.client_id)
    if (same) return { status: 200, log: same, removed: [], retired: [] }
    if (deleted.has(req.client_id)) return { status: 410, code: 'ENTRY_DELETED' }
  }
  const held = logs.filter((l) => dayOf(l) === day).sort((a, b) => b.id - a.id)[0]
  const log: WeightLog = {
    id: held?.id ?? newId,
    ...written(req, day, now),
    ...(req.client_id ? { client_id: req.client_id } : {}),
    created_at: held?.created_at ?? utcInstant(now),
  }
  return { status: 201, log, removed: [], retired: held ? retiredBy([held], req.client_id) : [] }
}

/** PATCH weight/:id. The row keeps its client id, and any other row of its new day goes. */
export function updateWeight(
  logs: readonly WeightLog[], id: number, req: WeighInRequest, day: string, now: string,
): SavedWeighIn | WeighInRefusal {
  const held = logs.find((l) => l.id === id)
  if (!held) return { status: 404, code: 'ENTRY_NOT_FOUND' }
  const others = logs.filter((l) => l.id !== id && dayOf(l) === day)
  return {
    status: 200,
    log: { ...held, notes: undefined, ...written(req, day, now) },
    removed: others.map((l) => l.id),
    retired: retiredBy(others),
  }
}

/** DELETE weight/:id. */
export function deleteWeight(logs: readonly WeightLog[], id: number): { status: 200; removed: number[]; retired: string[] } | WeighInRefusal {
  const held = logs.find((l) => l.id === id)
  return held ? { status: 200, removed: [id], retired: retiredBy([held]) } : { status: 404, code: 'ENTRY_NOT_FOUND' }
}
