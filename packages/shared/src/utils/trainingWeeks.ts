import { addDays } from './dateUtils'
import { DEFAULT_DAYS_PER_WEEK, plannedDaysThisWeek, weekStartOf } from './weekPlan'

// Weeks in a row and the plates of the stack, from the days trained: the one place that counts them.
// A week runs from Monday and is asked for its own planned number of workouts. No day is ever
// missed; only a week that has ended without its number is looked at, and first the spare week, or
// a pause, stands in for it. trainingWeeks.fixtures.json has the shape of phone/cases, where it goes
// once the server counts the same way.

/** The planned number from one Monday on, until the next of these. Kept, so that a new number never rewrites a week that is over. */
export interface PlannedNumber {
  /** The Monday (YYYY-MM-DD). */
  week: string
  days: number
}

/** Ill or away. Both days included; without `to` it lasts until the next workout. Never more than MOST_PAUSED days. */
export interface Pause {
  from: string
  to?: string
}

export const MOST_PAUSED = 90
/** Weeks to keep before a used spare is back. */
export const WEEKS_TO_SPARE = 4

export type WeekState =
  /** Its number was met. */
  | 'kept'
  /** The spare week stood in for it. */
  | 'spared'
  /** Ill or away: neither counted nor held against anybody. */
  | 'paused'
  /** It ended under its number, with no spare: the next kept week is the first in a row again. */
  | 'ended'
  /** This week, its number not met yet. */
  | 'open'

export interface CountedWeek {
  week: string
  /** What it asked for: less than the planned number only in a first week that began late. */
  asked: number
  done: number
  state: WeekState
}

export interface TrainingWeeks {
  /** Every day with a finished workout is a plate, an extra one too. */
  plates: number
  /** Weeks in a row up to now. This week counts as soon as its number is met. */
  inARow: number
  spare: boolean
  /** Weeks still to keep until the spare is back; 0 while it is there. */
  toSpare: number
  /** From the first workout's week to this one. */
  weeks: CountedWeek[]
}

export interface TrainingWeeksInput {
  /** The day of every finished workout, in any order; two on one day are one, here as in the plan of a week. */
  trained: readonly string[]
  today: string
  numbers: readonly PlannedNumber[]
  pauses?: readonly Pause[]
  /** Days a week of the profile, for a phone that has kept no number yet. */
  daysPerWeek?: number | null
}

const whole = (n: number | null | undefined): number =>
  !n || n < 1 ? DEFAULT_DAYS_PER_WEEK : Math.min(7, Math.round(n))

/** The number planned for a week. The earliest one kept also speaks for the weeks before it. */
export function plannedNumber(numbers: readonly PlannedNumber[], week: string, daysPerWeek?: number | null): number {
  let at: PlannedNumber | undefined
  let first: PlannedNumber | undefined
  for (const n of numbers) {
    if (n.week <= week && (!at || n.week > at.week)) at = n
    if (!first || n.week < first.week) first = n
  }
  return whole((at ?? first)?.days ?? daysPerWeek)
}

/**
 * What to keep when somebody chooses another number of days: fewer count at once, more from next
 * Monday. Never under what this week already has.
 */
export function changedNumber(
  { numbers, trained, today, daysPerWeek }: TrainingWeeksInput, days: number,
): PlannedNumber[] {
  const week = weekStartOf(today)
  const next = addDays(week, 7)
  const now = plannedNumber(numbers, week, daysPerWeek)
  const wanted = whole(days)
  const done = new Set(trained.filter((d) => d >= week && d < next)).size
  // Before the first workout nothing has been asked yet: an answer corrected then holds at once.
  const thisWeek = trained.length ? Math.min(now, Math.max(wanted, done)) : wanted
  return [
    // Also when it stays the same: without it the new number would speak for the weeks before.
    { week, days: thisWeek },
    ...(thisWeek !== wanted || numbers.some((n) => n.week === next) ? [{ week: next, days: wanted }] : []),
  ]
}

/** Why a pause cannot be kept, or null. It may lie in the past: ill is often said afterwards. */
export function pauseRefusal(pause: Pause, today: string): 'order' | 'tooLong' | 'tooOld' | 'later' | null {
  if (pause.from > today) return 'later'
  if (pause.to !== undefined && pause.to < pause.from) return 'order'
  if (pause.to !== undefined && pause.to > addDays(pause.from, MOST_PAUSED - 1)) return 'tooLong'
  if (addDays(pause.from, MOST_PAUSED) < today && pause.to === undefined) return 'tooOld'
  return null
}

/** The last day of a pause. */
export function pauseEnd(pause: Pause, trained: readonly string[]): string {
  const most = addDays(pause.from, MOST_PAUSED - 1)
  if (pause.to !== undefined) return pause.to < most ? pause.to : most
  // The day it began may have had its workout before.
  const back = trained.reduce((a, d) => (d > pause.from && (!a || d < a) ? d : a), '')
  const before = back && addDays(back, -1)
  return before && before < most ? before : most
}

export function trainingWeeks(input: TrainingWeeksInput): TrainingWeeks {
  const { today, numbers, daysPerWeek } = input
  const last = weekStartOf(today)
  const end = addDays(last, 7)
  // A clock that was wrong can leave a workout in a week still to come.
  const trained = [...new Set(input.trained)].filter((d) => d < end)
  const pauses = (input.pauses ?? []).map((p) => ({ from: p.from, to: pauseEnd(p, trained) }))
  const done = new Map<string, number>()
  for (const day of trained) {
    const week = weekStartOf(day)
    done.set(week, (done.get(week) ?? 0) + 1)
  }
  const out: TrainingWeeks = { plates: trained.length, inARow: 0, spare: true, toSpare: 0, weeks: [] }
  if (!trained.length) return out

  const firstDay = trained.reduce((a, b) => (b < a ? b : a))
  for (let week = weekStartOf(firstDay); week <= last; week = addDays(week, 7)) {
    const number = plannedNumber(numbers, week, daysPerWeek)
    const count = done.get(week) ?? 0
    const asked = out.weeks.length ? number
      // The days the plan itself would still have put into that week.
      : Math.min(number, 1 + plannedDaysThisWeek({ daysPerWeek: number, trained: [firstDay], today: firstDay }).length)
    const sunday = addDays(week, 6)
    const state: WeekState = count >= asked ? 'kept'
      : pauses.some((p) => p.from <= sunday && p.to >= week) ? 'paused'
        : week === last ? 'open'
          : out.spare ? 'spared' : 'ended'
    out.weeks.push({ week, asked, done: count, state })
    if (state === 'kept') {
      out.inARow++
      if (!out.spare && --out.toSpare === 0) out.spare = true
    } else if (state === 'spared') {
      out.spare = false
      out.toSpare = WEEKS_TO_SPARE
    } else if (state === 'ended') {
      out.inARow = 0
    }
  }
  return out
}

// How they lie on the phone: ordinary documents, whose `day` is the Monday, or the first day of the
// pause. A number's uid is made from its Monday, so two phones that change the same week write one
// document and the later edit stands.
export interface PlannedNumberDoc { days: number }
export const plannedNumberUid = (week: string) => `week-number-${week}`
/** An open end stays null: when it ended is worked out, never written back. */
export interface PauseDoc { to: string | null }
