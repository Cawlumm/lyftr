import type { FoodHistoryPoint } from '../types'
import { addDays } from './dateUtils'

// Food over time: a bowl for each day, or for each week over a longer stretch. A day with nothing
// written down is a gap: it is no bowl of zero and counts in no average.

export type FoodRange = 'weeks' | 'month' | 'quarter'
export const FOOD_RANGE_DAYS: Record<FoodRange, number> = { weeks: 14, month: 28, quarter: 91 }

export interface FoodBowl {
  from: string
  to: string
  /** What was eaten, a week's bowl being the average of its written days. null: nothing written. */
  kcal: number | null
}

export interface FoodOverTime {
  bowls: FoodBowl[]
  /** A day on average, today left out while it is still going and there is another day. null: no days. */
  average: { kcal: number; protein: number; carbs: number; fat: number; fiber: number | null } | null
}

export function foodOverTime(points: readonly FoodHistoryPoint[], today: string, range: FoodRange): FoodOverTime {
  const days = FOOD_RANGE_DAYS[range]
  const first = addDays(today, 1 - days)
  const written = new Map(points.filter((p) => p.date >= first && p.date <= today).map((p) => [p.date, p]))
  const size = range === 'weeks' ? 1 : 7
  const mean = (list: FoodHistoryPoint[], k: 'calories' | 'protein' | 'carbs' | 'fat') =>
    list.reduce((n, p) => n + (p[k] || 0), 0) / list.length
  const bowls = Array.from({ length: days / size }, (_, i): FoodBowl => {
    const from = addDays(first, i * size)
    const to = addDays(from, size - 1)
    let held = [...written.values()].filter((p) => p.date >= from && p.date <= to)
    // Today is not over, so it does not pull its week down.
    if (size > 1 && held.length > 1) held = held.filter((p) => p.date !== today)
    return { from, to, kcal: held.length ? mean(held, 'calories') : null }
  })
  let whole = [...written.values()]
  if (whole.length > 1) whole = whole.filter((p) => p.date !== today)
  return {
    bowls,
    average: whole.length
      ? {
          kcal: mean(whole, 'calories'), protein: mean(whole, 'protein'), carbs: mean(whole, 'carbs'), fat: mean(whole, 'fat'),
          fiber: whole.every((p) => p.fiber != null) ? whole.reduce((n, p) => n + p.fiber!, 0) / whole.length : null,
        }
      : null,
  }
}
