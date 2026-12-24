import type { WeightLog } from '../types'
import { addDays, daysBetween, entryDay } from './dateUtils'

// Body weight over time: one point for each day weighed, and the average of the seven days ending
// on it, so one heavy dinner does not look like news. Weights stay in pounds; days are the
// entries' own.

export interface TrendPoint {
  day: string
  /** The day's weight; the mean of them when there were two. */
  lbs: number
  average: number
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

export function weightTrend(logs: readonly WeightLog[]): TrendPoint[] {
  const days = new Map<string, number[]>()
  for (const log of logs) days.set(entryDay(log), [...(days.get(entryDay(log)) ?? []), log.weight])
  const sorted = [...days].map(([day, all]) => ({ day, lbs: mean(all) })).sort((a, b) => a.day.localeCompare(b.day))
  return sorted.map((point, i) => {
    const from = addDays(point.day, -6)
    const week = sorted.slice(Math.max(0, i - 6), i + 1).filter((p) => p.day >= from)
    return { ...point, average: mean(week.map((p) => p.lbs)) }
  })
}

/** How far the average has moved against a week before, in pounds. Null when there is nothing to
 *  compare: the last weigh-in is over a week old, or there is none from a week before it. */
export function weekChange(points: readonly TrendPoint[], today: string): number | null {
  const last = points[points.length - 1]
  if (!last || daysBetween(last.day, today) > 6) return null
  const cut = addDays(last.day, -7)
  const before = [...points].reverse().find((p) => p.day <= cut)
  return before && daysBetween(before.day, last.day) <= 13 ? last.average - before.average : null
}
