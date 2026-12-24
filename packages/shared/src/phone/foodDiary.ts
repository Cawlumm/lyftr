// The food diary (backend/stores/food.go, controllers/food.go): a day's entries and totals, the
// history, and what a save, edit or delete writes. Usual, saved and own foods are foodLists.ts.
// The answers both must give are in cases/foodDiary.json: change a rule there first.

import './marker'
import type { DailyStats, FoodHistoryPoint, FoodLog } from '../types'
import { addDays, utcOffsetMinutes } from '../utils/dateUtils'
import { foodRefusal, trimmedFood, type Refusal } from './limits'
import { ownDay, utcInstant } from './workoutDocs'

/** An entry as the phone holds it: the offset gives its local hour, which no answer names. */
export type FoodRow = FoodLog & { tz_offset_minutes?: number }

/** A food written by hand, kept without a star. */
export interface OwnFoodRow {
  id: number
  name: string
  brand: string
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  servings: number
  serving_size: string
  serving_quantity: number
  serving_unit: 'g' | 'ml' | ''
  used_at: string
}

export interface FoodRequest {
  name: string
  brand?: string
  meal: FoodLog['meal']
  calories?: number
  protein?: number
  carbs?: number
  fat?: number
  fiber?: number
  servings?: number
  serving_size?: string
  serving_quantity?: number
  serving_unit?: 'g' | 'ml' | ''
  barcode?: string
  image_url?: string
  logged_at?: string
  logged_on?: string
  tz_offset_minutes?: number
  own?: boolean
  client_id?: string
}

/** The day a row was filed under; a row without one is read by its instant's UTC day. */
export const foodDayOf = (row: Pick<FoodLog, 'logged_on' | 'logged_at'>): string => row.logged_on || row.logged_at.slice(0, 10)

const inOrder = (a: FoodLog, b: FoodLog): number => Date.parse(a.logged_at) - Date.parse(b.logged_at) || a.id - b.id

/** The server's check of a `date=`; the caller passes today when the call names none. */
export const dateRefusal = (day: string): Refusal | null =>
  addDays(day, 0) === day && day ? null : { status: 400, code: 'INVALID_DATE' }

/** GET food?date=: the day's entries as they were eaten. */
export const foodByDay = <T extends FoodLog>(rows: readonly T[], day: string): T[] =>
  rows.filter((r) => foodDayOf(r) === day).sort(inOrder)

const sum = (rows: readonly FoodLog[]) => rows.reduce(
  (t, r) => ({
    calories: t.calories + r.calories, protein: t.protein + r.protein, carbs: t.carbs + r.carbs,
    fat: t.fat + r.fat, fiber: t.fiber + (r.fiber ?? 0),
  }),
  { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
)

/** GET food/stats. A workout counts on its own day, by the offset it was recorded with. */
export function foodStats(
  rows: readonly FoodLog[], workouts: readonly { started_at: string; tz_offset_minutes?: number }[], day: string,
): DailyStats {
  const t = sum(foodByDay(rows, day))
  return {
    date: day,
    total_calories: t.calories, total_protein: t.protein, total_carbs: t.carbs, total_fat: t.fat, total_fiber: t.fiber,
    workout_count: workouts.filter((w) => ownDay(w) === day).length,
  }
}

/** GET food/history: the totals of each day with an entry, from `days` before today on, later days too. */
export function foodHistory(rows: readonly FoodLog[], today: string, days = 30): FoodHistoryPoint[] {
  const since = addDays(today, -(days > 0 && days <= 365 ? days : 30))
  const byDay = new Map<string, FoodLog[]>()
  for (const r of [...rows].sort(inOrder)) {
    const day = foodDayOf(r)
    if (day < since) continue
    const held = byDay.get(day)
    if (held) held.push(r)
    else byDay.set(day, [r])
  }
  return [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, list]) => ({ date, ...sum(list) }))
}

/** What a save writes. `retired` are client ids that must never make a row again. */
export interface SavedFoodLog {
  status: 200 | 201
  log: FoodRow
  /** The own food this save adds or brings up to date. */
  own?: OwnFoodRow
  retired: string[]
}

// The server reads a time as RFC 3339 and nothing looser, before it judges anything else.
const TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/
const timeRefusal = (req: FoodRequest): Refusal | null => {
  if (req.logged_at == null) return null
  const day = TIME.exec(req.logged_at)?.[1]
  return day && addDays(day, 0) === day ? null : { status: 400, code: 'BODY_UNREADABLE' }
}

// The request as the server stores it.
const stored = (req: FoodRequest, now: string) => {
  const logged_at = utcInstant(req.logged_at || now)
  const { name, brand } = trimmedFood(req)
  return {
    name, brand, meal: req.meal,
    calories: req.calories ?? 0, protein: req.protein ?? 0, carbs: req.carbs ?? 0, fat: req.fat ?? 0, fiber: req.fiber ?? 0,
    servings: req.servings || 1, serving_size: req.serving_size ?? '',
    serving_quantity: req.serving_quantity ?? 0, serving_unit: req.serving_unit ?? '' as const,
    ...(req.barcode ? { barcode: req.barcode } : {}),
    ...(req.image_url ? { image_url: req.image_url } : {}),
    logged_at,
  }
}

const offsetOf = (req: FoodRequest, logged_at: string): number => req.tz_offset_minutes ?? utcOffsetMinutes(logged_at)

// The day the call names (stampFood always does), else the entry's own local one.
const filedOn = (req: FoodRequest, logged_at: string, offset: number): string =>
  req.logged_on || ownDay({ started_at: logged_at, tz_offset_minutes: offset })

/**
 * keepOwnFood: an entry marked as written by hand adds or replaces the own food of its name and
 * brand; any other only brings one of that name up to date. A packet with a barcode is neither.
 */
function ownKept(own: readonly OwnFoodRow[], row: FoodRow, byHand: boolean | undefined, newId: number, now: string): OwnFoodRow | undefined {
  if (row.barcode) return undefined
  const held = own.find((o) => o.name === row.name && o.brand === row.brand)
  if (!held && !byHand) return undefined
  return {
    id: held?.id ?? newId, name: row.name, brand: row.brand ?? '',
    calories: row.calories, protein: row.protein, carbs: row.carbs, fat: row.fat, fiber: row.fiber ?? 0,
    servings: row.servings, serving_size: row.serving_size ?? '',
    serving_quantity: row.serving_quantity ?? 0, serving_unit: row.serving_unit ?? '',
    used_at: utcInstant(now),
  }
}

/**
 * POST food. `newId` and `newOwnId` are the numbers new rows would take, `deleted` the client ids
 * retired so far. A replayed client id answers the entry already there and writes nothing.
 */
export function logFood(
  rows: readonly FoodRow[], own: readonly OwnFoodRow[], deleted: ReadonlySet<string>,
  req: FoodRequest, newId: number, newOwnId: number, now: string,
): SavedFoodLog | Refusal {
  const refused = timeRefusal(req) ?? foodRefusal(req)
  if (refused) return refused
  if (req.client_id) {
    const same = rows.find((r) => r.client_id === req.client_id)
    if (same) return { status: 200, log: same, retired: [] }
    if (deleted.has(req.client_id)) return { status: 410, code: 'ENTRY_DELETED' }
  }
  const values = stored(req, now)
  const offset = offsetOf(req, values.logged_at)
  const log: FoodRow = {
    id: newId, ...values,
    logged_on: filedOn(req, values.logged_at, offset),
    tz_offset_minutes: offset,
    ...(req.client_id ? { client_id: req.client_id } : {}),
    created_at: utcInstant(now),
  }
  const kept = ownKept(own, log, req.own, newOwnId, now)
  return { status: 201, log, ...(kept && { own: kept }), retired: [] }
}

/**
 * PATCH food/:id. The row keeps its client id. An entry that did not move keeps its offset,
 * wherever it is edited from; an own food changes only when the edit says the entry is that food.
 */
export function updateFood(
  rows: readonly FoodRow[], own: readonly OwnFoodRow[], id: number, req: FoodRequest, newOwnId: number, now: string,
): SavedFoodLog | Refusal {
  const refused = timeRefusal(req) ?? foodRefusal(req, true)
  if (refused) return refused
  const held = rows.find((r) => r.id === id)
  if (!held) return { status: 404, code: 'ENTRY_NOT_FOUND' }
  const values = stored(req, now)
  const unmoved = values.logged_at === utcInstant(held.logged_at) ? held.tz_offset_minutes : undefined
  const log: FoodRow = {
    id, ...values,
    logged_on: filedOn(req, values.logged_at, offsetOf(req, values.logged_at)),
    tz_offset_minutes: unmoved ?? offsetOf(req, values.logged_at),
    ...(held.client_id ? { client_id: held.client_id } : {}),
    created_at: held.created_at,
  }
  const kept = req.own ? ownKept(own, log, true, newOwnId, now) : undefined
  return { status: 200, log, ...(kept && { own: kept }), retired: [] }
}

/** GET food/:id. */
export const getFood = <T extends FoodLog>(rows: readonly T[], id: number): T | Refusal =>
  rows.find((r) => r.id === id) ?? { status: 404, code: 'ENTRY_NOT_FOUND' }

/** DELETE food/:id. */
export function deleteFood(rows: readonly FoodRow[], id: number): { status: 200; removed: number[]; retired: string[] } | Refusal {
  const held = rows.find((r) => r.id === id)
  if (!held) return { status: 404, code: 'ENTRY_NOT_FOUND' }
  return { status: 200, removed: [id], retired: held.client_id ? [held.client_id] : [] }
}
