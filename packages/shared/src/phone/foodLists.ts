// What is usually eaten (backend/stores/usual_food.go), the saved foods and the own foods. One
// favourite and one own food per name and brand. The diary is foodDiary.ts. The answers both must
// give are in cases/foodLists.json: change a rule there first.

import './marker'
import type { FoodPortion, SavedFood, UsualFoodAnswer } from '../types'
import { addDays } from '../utils/dateUtils'
import { dateRefusal, type FoodRow, type OwnFoodRow } from './foodDiary'
import { savedFoodRefusal, trimmedFood, type Refusal } from './limits'
import { utcInstant } from './workoutDocs'

export const USUAL_DAYS = 42
const USUAL_HOURS = 2
const USUAL_MAX = 8
const OWN_MAX = 50

/** By bytes, as SQLite and Go sort: UTF-16 puts an emoji before the letters of U+E000 and up. */
function byBytes(a: string, b: string): number {
  const left = [...a]
  const right = [...b]
  for (let i = 0; i < left.length && i < right.length; i++) {
    const apart = left[i].codePointAt(0)! - right[i].codePointAt(0)!
    if (apart) return apart
  }
  return left.length - right.length
}

// strings.ToLower: letter by letter, so no final sigma, and İ becomes a plain i.
const goLower = (s: string): string => [...s].map((c) => (c === 'İ' ? 'i' : c.toLowerCase())).join('')

// Not mealForHour of utils/food.ts: the server's hours for reading a noon entry differ.
const mealAt = (hour: number): FoodPortion['meal'] =>
  hour >= 4 && hour < 11 ? 'breakfast' : hour >= 11 && hour < 16 ? 'lunch' : hour >= 17 && hour < 23 ? 'dinner' : 'snacks'

// Exactly noon is what is stamped when only the day is known, so such an entry goes by its meal.
function eatenAround(row: FoodRow, hour: number): boolean {
  const local = new Date(Date.parse(row.logged_at) + (row.tz_offset_minutes ?? 0) * 60_000)
  if (local.getUTCHours() === 12 && !local.getUTCMinutes() && !local.getUTCSeconds() && !local.getUTCMilliseconds()) {
    return row.meal === mealAt(hour)
  }
  const apart = (local.getUTCHours() - hour + 24) % 24
  return Math.min(apart, 24 - apart) <= USUAL_HOURS
}

// A row's amount, with what is empty left out as the server leaves it.
const portion = (r: FoodRow | OwnFoodRow): FoodPortion => {
  const row = r as Partial<FoodRow> & OwnFoodRow
  return {
    name: row.name,
    ...(row.brand ? { brand: row.brand } : {}),
    ...(row.meal ? { meal: row.meal } : {}),
    calories: row.calories, protein: row.protein, carbs: row.carbs, fat: row.fat, fiber: row.fiber ?? 0,
    servings: row.servings,
    ...(row.serving_size ? { serving_size: row.serving_size } : {}),
    ...(row.serving_quantity ? { serving_quantity: row.serving_quantity } : {}),
    ...(row.serving_unit ? { serving_unit: row.serving_unit } : {}),
    ...(row.barcode ? { barcode: row.barcode } : {}),
    ...(row.image_url ? { image_url: row.image_url } : {}),
  }
}

/**
 * GET food/usual. `date` and `hour` are the reader's; the caller passes today and this hour when
 * the call names none. Foods are ranked by the number of days they were eaten around the hour,
 * the latest first among equals, and carry the amount of the last time at any hour.
 */
export function usualFood(
  rows: readonly FoodRow[], own: readonly OwnFoodRow[], { date, hour }: { date: string; hour: number }, userId: number,
): UsualFoodAnswer | Refusal {
  const refused = dateRefusal(date)
  if (refused) return refused
  const since = addDays(date, -(USUAL_DAYS - 1))
  const yesterday = addDays(date, -1)
  const window = rows
    .filter((r) => r.logged_on >= since && r.logged_on <= date)
    .sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at) || a.id - b.id)

  const foods = new Map<string, { last: FoodRow; days: Set<string>; at: number }>()
  for (const row of window) {
    const key = JSON.stringify([goLower(row.name), goLower(row.brand ?? '')])
    let food = foods.get(key)
    if (!food) foods.set(key, (food = { last: row, days: new Set(), at: 0 }))
    food.last = row // rows come oldest first
    if (eatenAround(row, hour)) {
      food.days.add(row.logged_on)
      food.at = Date.parse(row.logged_at)
    }
  }
  const usual = [...foods.values()]
    .filter((f) => f.days.size)
    .sort((a, b) => b.days.size - a.days.size || b.at - a.at || byBytes(a.last.name, b.last.name))
    .slice(0, USUAL_MAX)

  return {
    user_id: userId,
    date,
    hour,
    usual: usual.map((f) => portion(f.last)),
    yesterday: window.filter((r) => r.logged_on === yesterday).map(portion),
    own: [...own]
      .sort((a, b) => Date.parse(b.used_at) - Date.parse(a.used_at) || b.id - a.id)
      .slice(0, OWN_MAX)
      .map((o) => ({ id: o.id, ...portion(o) })),
  }
}

export type SavedFoodRow = SavedFood & { created_at?: string }

export type SaveFoodRequest = Omit<Partial<SavedFood>, 'id'> & { name: string }

/** GET food/saved: by name. */
export const savedFoods = <T extends SavedFood>(saved: readonly T[]): T[] =>
  [...saved].sort((a, b) => byBytes(a.name, b.name) || byBytes(a.brand ?? '', b.brand ?? ''))

/** POST food/saved. A food already saved under this name and brand is answered as it is. */
export function saveFood(
  saved: readonly SavedFoodRow[], req: SaveFoodRequest, newId: number, now: string,
): { status: 200 | 201; food: SavedFoodRow } | Refusal {
  const refused = savedFoodRefusal(req)
  if (refused) return refused
  const { name, brand } = trimmedFood(req)
  const held = saved.find((s) => s.name === name && s.brand === brand)
  if (held) return { status: 200, food: held }
  return {
    status: 201,
    food: {
      id: newId, name, brand,
      calories: req.calories ?? 0, protein: req.protein ?? 0, carbs: req.carbs ?? 0, fat: req.fat ?? 0, fiber: req.fiber ?? 0,
      serving_size: req.serving_size ?? '', serving_quantity: req.serving_quantity ?? 0, serving_unit: req.serving_unit ?? '',
      ...(req.barcode ? { barcode: req.barcode } : {}),
      created_at: utcInstant(now),
    },
  }
}

const gone = (rows: readonly { id: number }[], id: number): { status: 200; removed: number[] } | Refusal =>
  rows.some((r) => r.id === id) ? { status: 200, removed: [id] } : { status: 404, code: 'SAVED_FOOD_NOT_FOUND' }

/** DELETE food/saved/:id. */
export const deleteSavedFood = (saved: readonly SavedFood[], id: number) => gone(saved, id)

/** DELETE food/own/:id. */
export const deleteOwnFood = (own: readonly OwnFoodRow[], id: number) => gone(own, id)
