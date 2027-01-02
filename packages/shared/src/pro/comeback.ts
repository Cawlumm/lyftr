// After a break (plan section 3.3). Only the days of past workouts and `today` go in.

import { addDays, daysBetween } from '../utils/dateUtils'
import { weekStartOf } from '../utils/weekPlan'

export const AWAY_HALF = 14
export const AWAY_LIGHTER = 28
export const AWAY_LONG = 70
export const AWAY_HALF_YEAR = 182

export const AWAY_YEAR = 365

/** One week back: the share of the weight from before, and whether only half the sets are done. `fresh`
 *  after a year: the old weight says nothing any more and the person picks a light one. */
export interface EaseStep { share: number; half: boolean; fresh?: true }

/** The weeks back after a break, first to last, never more than four. The shares are practice, not
 *  measured: no study gives a number for each week. */
export function easeSteps(away: number): EaseStep[] {
  const steps = (...shares: [number, boolean?][]) => shares.map(([share, half]): EaseStep => ({ share, half: !!half }))
  if (away < AWAY_HALF) return []
  if (away < AWAY_LIGHTER) return steps([0.9, true])
  if (away < AWAY_LONG) return steps([0.9, true], [0.95])
  if (away < AWAY_HALF_YEAR) return steps([0.75, true], [0.8, true], [0.87], [0.94])
  if (away < AWAY_YEAR) return steps([0.6, true], [0.7, true], [0.8], [0.9])
  return steps([0.6, true], [0.7], [0.8], [0.9]).map((s) => ({ ...s, fresh: true }))
}

/** What comes after the weeks back from more than a year away: the plan in full, still without the
 *  weights from before. */
export const FRESH: EaseStep = { share: 1, half: false, fresh: true }

/** The most workouts in a week back: a full week straight after a short one is a jump too. */
export const mostWorkouts = (week: number): number => (week < 2 ? 3 + week : 2 + 2 * week)

export interface Break {
  away: number
  /** The first day trained after it; absent while there is none. */
  since?: string
  /** The week back `today` is in, from 0. */
  week: number
}

export interface BreakRule {
  /** Workouts a week back takes before the next one comes. */
  need?: number
  /** Days without that are a break. */
  least?: number
}

/** The week back `today` is in for somebody whose first one began on `began`. The next one comes on a
 *  Monday, and only after `need` workouts in this one, however many weeks that takes. A pause of
 *  `least` days starts them again. `steps` or more: they are done, and stay done. */
export function weekBack(began: string, trained: readonly string[], today: string, steps: number, { need = 2, least = AWAY_HALF }: BreakRule = {}, first = 0): number {
  let [week, count, last, monday] = [first, 0, began, weekStartOf(began)]
  for (const day of [...new Set(trained.filter((d) => d >= began && d < today)), today]) {
    for (; monday < weekStartOf(day); monday = addDays(monday, 7)) {
      if (count < need) continue
      week++
      count = 0
      if (week >= steps) return week
    }
    if (daysBetween(last, day) >= least) [week, count] = [0, 0]
    last = day
    count++
  }
  return week
}

/** The break whose weeks back are not all done yet. `trained` as for `comeback`. */
export function lastBreak(trained: readonly string[], today: string, rule: BreakRule = {}): Break | null {
  const days = [...new Set(trained)]
  if (!days.length) return null
  let held: { away: number; since?: string } | null = null
  // The week back on a day, the pause that ends on it left out of the count.
  const at = (b: { away: number; since?: string }, day: string) => (b.since ? weekBack(b.since, days, day, easeSteps(b.away).length, rule) : 0)
  for (let i = 1; i <= days.length; i++) {
    const day = days[i] ?? today
    const gap = daysBetween(days[i - 1], day)
    if (gap < (rule.least ?? AWAY_HALF)) continue
    const back = i < days.length ? day : undefined
    // Paused again before the way back was done: it is still the way back from the longer break, and
    // the weights still go by what was lifted before that.
    held = held && at(held, day) < easeSteps(held.away).length
      ? { away: Math.max(held.away, gap), since: held.since }
      : { away: gap, since: back }
  }
  if (!held) return null
  const week = at(held, today)
  return week < easeSteps(held.away).length ? { away: held.away, ...(held.since && { since: held.since }), week } : null
}

export interface Comeback {
  away: number
  /** The share of the weight from before the break. */
  weight: number
  halfSets: boolean
  /** First or second week back. */
  week: 1 | 2
  /** The first day trained after the break; absent while there is none yet. */
  since?: string
  /** True after ten weeks: the run should be started again. */
  newRun: boolean
}

export function comebackFor(away: number, week: 1 | 2): Comeback | null {
  if (away < AWAY_HALF) return null
  const c = { away, week, newRun: false, halfSets: false, weight: 1 }
  if (week === 2) return away >= AWAY_LIGHTER && away < AWAY_LONG ? { ...c, weight: 0.95 } : null
  if (away >= AWAY_LONG) return { ...c, halfSets: true, weight: 0.8, newRun: true }
  return { ...c, halfSets: true, weight: away >= AWAY_LIGHTER ? 0.9 : 1 }
}

/** Where `today` stands after the last break: null when there is nothing to ease into.
 *  `trained` is every finished workout's day, oldest first, none after `today`. */
export function comeback(trained: readonly string[], today: string): Comeback | null {
  const last = trained[trained.length - 1]
  if (!last) return null
  const since = daysBetween(last, today)
  if (since >= AWAY_HALF) return comebackFor(since, 1)
  for (let i = trained.length - 1; i > 0; i--) {
    const back = trained[i]
    if (today >= addDays(back, 14)) return null
    const away = daysBetween(trained[i - 1], back)
    if (away < AWAY_HALF) continue
    const week = today < addDays(back, 7) ? 1 : 2
    const stands = comebackFor(away, week)
    return stands && { ...stands, since: back }
  }
  return null
}

/** The past workout days in the eased weeks after a break: they say nothing about the next step.
 *  After ten weeks or more none are marked, since the lifting starts again from what was done. */
export function easedDays(trained: readonly string[]): Set<string> {
  const eased = new Set<string>()
  for (let i = 1; i < trained.length; i++) {
    const away = daysBetween(trained[i - 1], trained[i])
    if (away < AWAY_HALF || away >= AWAY_LONG) continue
    const end = addDays(trained[i], away >= AWAY_LIGHTER ? 14 : 7)
    for (let j = i; j < trained.length && trained[j] < end; j++) eased.add(trained[j])
  }
  return eased
}

/** True when there were ten weeks or more without a workout during the run that began `began`, or
 *  are now. A break from before the run is not one of its own. */
export function longBreakSince(trained: readonly string[], began: string, today: string): boolean {
  let last = began
  for (const d of [...trained, today]) {
    if (d < began) continue
    if (daysBetween(last, d) >= AWAY_LONG) return true
    last = d
  }
  return false
}
