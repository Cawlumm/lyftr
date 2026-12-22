import { addDays, weekdayOf } from './dateUtils'

// Days from a workout to the next one, by days a week and by the weekday trained (0 = Sunday).
// Up to three days a week there is a day off between two sessions and the weekend absorbs the odd
// day; from four on, sessions follow each other with the days off spread. Started on a Monday and
// followed as suggested, each row lands on exactly its number of days every week.
const GAP: Record<number, readonly number[]> = {
  1: [7, 7, 7, 7, 7, 7, 7],
  2: [3, 3, 3, 3, 4, 4, 4],
  3: [2, 2, 2, 2, 2, 3, 2],
  4: [2, 1, 2, 2, 1, 3, 2],
  5: [1, 1, 1, 2, 1, 1, 2],
  6: [1, 1, 1, 1, 1, 1, 2],
  7: [1, 1, 1, 1, 1, 1, 1],
}

// What an unanswered "days a week" stands for, the same as the starter plan assumes.
export const DEFAULT_DAYS_PER_WEEK = 3

const perWeekOf = (n: number | null | undefined): number =>
  !n || n < 1 ? DEFAULT_DAYS_PER_WEEK : Math.min(7, Math.round(n))

/** The day to train next, from days a week and the day just trained (both YYYY-MM-DD). '' for a day that is not one. */
export function suggestNextDay(daysPerWeek: number | null | undefined, trained: string): string {
  const weekday = weekdayOf(trained)
  return weekday < 0 ? '' : addDays(trained, GAP[perWeekOf(daysPerWeek)][weekday])
}

/** The Monday of a day's week. */
export const weekStartOf = (day: string): string => addDays(day, -((weekdayOf(day) + 6) % 7))

export interface WeekInput {
  daysPerWeek: number
  /** The day of every finished workout known, in any order; two on one day count twice. */
  trained: string[]
  today: string
}

const countInWeek = (trained: string[], monday: string): number => {
  const next = addDays(monday, 7)
  return trained.filter((d) => d >= monday && d < next).length
}

/** The next day to train as of today: never in the past, and next week once this week's number is met. */
export function nextWorkoutDay({ daysPerWeek, trained, today }: WeekInput): string {
  const last = trained.reduce((a, b) => (b > a ? b : a), '')
  const suggested = last ? suggestNextDay(daysPerWeek, last) : today
  const day = suggested > today ? suggested : today
  const monday = weekStartOf(day)
  return countInWeek(trained, monday) >= perWeekOf(daysPerWeek) ? addDays(monday, 7) : day
}

/** The days left to train this week, first to last; only today and later. */
export function plannedDaysThisWeek(week: WeekInput): string[] {
  const monday = weekStartOf(week.today)
  const end = addDays(monday, 7)
  let left = perWeekOf(week.daysPerWeek) - countInWeek(week.trained, monday)
  const days: string[] = []
  for (let day = nextWorkoutDay(week); left > 0 && day < end; day = suggestNextDay(week.daysPerWeek, day), left--) days.push(day)
  return days
}
