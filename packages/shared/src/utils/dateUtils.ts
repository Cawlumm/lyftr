// One module per function: the package's index brings all of its functions into the web bundle.
import { format } from 'date-fns/format'
import { es } from 'date-fns/locale/es'
import type { Locale } from 'date-fns'
import type en from '../i18n/locales/en.json'
import { i18n } from '../i18n'
// The one place a calendar day is produced or read on the client.
//
// The model, which common fitness-tracker APIs all use: a
// row stores the instant it happened *plus* enough to name its own day, and that day
// is never re-derived from wherever the reader happens to be standing.
//
//   diary entries (food, weight) — instant `logged_at` + stored day `logged_on`
//   workouts                     — instant `started_at` + offset `tz_offset_minutes`
//
// Two shapes because the two questions differ. A diary entry is *about* a day and the
// user picks it; a workout happened at a moment and its day follows from where that
// moment was. Those APIs split them identically — a food log carries a plain date with no
// time at all, an activity carries an offset inline on its start time.
//
// The device zone still answers exactly one question, "what day is it now", for
// `todayStr` and `daysAgoStr`. Everywhere else read the stored answer: `entryDay` and
// `workoutDay` exist so no screen has to remember which of the two shapes it holds.
//
// Instants are persisted as UTC ISO strings and rendered in the device's zone.

/**
 * The calendar day a Date shows on the device clock, as YYYY-MM-DD. The inverse of
 * `dayToLocalDate`: a date picker hands back a Date, and its day is what the user saw.
 */
export const dateToDay = (d: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Today's calendar date as YYYY-MM-DD in the device's local timezone. */
export const todayStr = (): string => dateToDay(new Date())



/**
 * The calendar day an instant falls on, in the device's local timezone.
 *
 * The inverse of `dayToInstant`, and the read half of the same loop: load an entry,
 * show its day in a date field, save the picked day back as an instant. The pair is
 * lossy in one direction only — this discards the time, which is why the other one
 * takes the previous timestamp to put it back.
 */
export const instantToDay = (iso: string): string => {
  const d = new Date(iso)
  // An unreadable instant has no day, and must not be given one that looks real.
  // This used to build the string from NaN components and hand back "NaN-NaN-NaN",
  // which is a plausible-looking key: it groups, it sorts, it compares unequal to
  // every real day, so a row with a missing started_at quietly formed its own bucket
  // instead of being recognised as unknown. '' is falsy, so callers that already
  // guard (entryDay's `logged_on || ...`) fall through correctly.
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * The instant to store for a user-picked calendar day. The inverse of
 * `instantToDay`.
 *
 * One rule for every date the user chooses, replacing the four this codebase grew:
 * a fake noon anchor, a bare `new Date(ymd)` (which parses as UTC midnight and put
 * west-of-UTC users on the previous day), a real `new Date()`, and a local
 * keep-the-time helper that existed in exactly one screen.
 *
 * `previousIso` is the entry's current timestamp when editing: the day moves and the
 * time-of-day is preserved, so re-dating an entry doesn't silently restamp when it
 * happened. Without it the time defaults to local noon — furthest from either
 * midnight, so the entry stays on the intended day under any offset the server might
 * later resolve it in.
 *
 * Built from explicit components rather than `new Date('YYYY-MM-DDTHH:MM:SS')`:
 * pre-iOS 14.5 Safari parsed that string form as UTC, the same class of bug this
 * function exists to remove.
 */
export const dayToInstant = (yyyyMmDd: string, previousIso?: string): string => {
  const [y, m, d] = yyyyMmDd.split('-').map(Number)
  const prev = previousIso ? new Date(previousIso) : null
  const valid = prev && !Number.isNaN(prev.getTime())
  return new Date(
    y, (m ?? 1) - 1, d ?? 1,
    valid ? prev.getHours() : 12,
    valid ? prev.getMinutes() : 0,
    valid ? prev.getSeconds() : 0,
    0,
  ).toISOString()
}

/**
 * The instant to save a food entry with. Its time of day is what "usually eaten at this hour"
 * reads, so it is the real one when that is known: now, for an entry filed today; what the entry
 * already has, when an edit leaves its day alone. Otherwise {@link dayToInstant}: the entry's old
 * clock time on the new day, or noon, which the server reads as "time unknown".
 */
export const foodInstant = (day: string, was?: { logged_at: string; day: string }): string => {
  if (was) return was.day === day ? was.logged_at : dayToInstant(day, was.logged_at)
  return day === todayStr() ? new Date().toISOString() : dayToInstant(day)
}

/**
 * A stored day (YYYY-MM-DD) as a local Date, for formatting it.
 *
 * Anchored at local noon so a formatter can never round or shift it across either
 * midnight, and built from explicit components for the reason dayToInstant spells out
 * above: `new Date('YYYY-MM-DDTHH:MM:SS')` is parsed as UTC by pre-iOS 14.5 Safari, so
 * every screen using that string form to render a stored day would show the next day
 * east of UTC — reintroducing, at display time, the bug this module exists to remove.
 */
export const dayToLocalDate = (yyyyMmDd: string): Date => {
  const [y, m, d] = yyyyMmDd.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0)
}
// NOT total: given anything that is not a YYYY-MM-DD day it returns an Invalid Date,
// and date-fns `format` throws RangeError on one rather than rendering a placeholder.
// Every display site is the idiom `format(dayToLocalDate(x), pattern)`, so an unknown
// day throws where it is drawn. That is contained by the route ErrorBoundary today; the
// real repair is one guarded day-formatter shared by both apps, which needs date-fns in
// @lyftr/shared and so is its own change.
/**
 * The local calendar day `n` days before today.
 *
 * One of the only two functions here that consults the device zone, and legitimately:
 * a window bound is a question about *now*, which no stored row can answer.
 *
 * Named so range queries build their day the same way `todayStr` does. The weight
 * chart previously used date-fns `format(subDays(new Date(), n), 'yyyy-MM-dd')`, a
 * fourth path to a day string that drifts the moment anything about the other three
 * changes.
 */
export const daysAgoStr = (n: number): string => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return instantToDay(d.toISOString())
}

/**
 * Whole calendar days from `dayA` to `dayB` (both YYYY-MM-DD), never negative: a day in the
 * future reads as 0. Counted in UTC on the day strings, so DST never makes a day 23 hours.
 */
export const daysBetween = (dayA: string, dayB: string): number => {
  const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
  const n = Math.round((ms(dayB) - ms(dayA)) / 86_400_000)
  return Number.isNaN(n) ? 0 : Math.max(0, n)
}

// A YYYY-MM-DD as UTC midnight, only to count days on; NaN for anything else.
const utcDay = (day: string): number =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) : NaN

/** The calendar day `n` days after `day` (before it when negative). Counted on the day strings, so DST never moves it. '' when `day` is not one. */
export const addDays = (day: string, n: number): string => {
  const ms = utcDay(day)
  return Number.isNaN(ms) ? '' : new Date(ms + n * 86_400_000).toISOString().slice(0, 10)
}

/** A calendar day's weekday, 0 = Sunday; -1 when it is not a day. */
export const weekdayOf = (day: string): number => {
  const ms = utcDay(day)
  return Number.isNaN(ms) ? -1 : new Date(ms).getUTCDay()
}

/**
 * The device's UTC offset in minutes at `iso` (default: now). New York in summer is
 * -240.
 *
 * Sign is flipped from `Date.getTimezoneOffset()`, which counts minutes *behind* UTC
 * (+240 for New York) — the opposite of every other convention, including the one the
 * server stores. Resolved at the given instant rather than now, so a workout logged
 * in July keeps the summer offset even if it is saved in December.
 */
export const utcOffsetMinutes = (iso?: string): number =>
  // Subtracted from 0 rather than negated: in UTC, negating gives -0.
  0 - (iso ? new Date(iso) : new Date()).getTimezoneOffset()

/**
 * Attach the calendar day an entry belongs to, for diary writes (food, weight).
 *
 * The day is what the server files the entry under, permanently — it is never
 * re-derived from the account's zone afterwards, so travelling cannot move it. Doing
 * this once in the API layer rather than at each call site means no screen can forget
 * it: a missing `logged_on` silently falls back to the server's guess.
 */
export const withLoggedOn = <T extends { logged_at?: string; logged_on?: string }>(data: T): T & { logged_on: string } => ({
  ...data,
  // A caller that names the day (a queued log replaying the one picked at save) is taken at
  // its word, like workoutAPI.create does for tz_offset_minutes.
  logged_on: data.logged_on || instantToDay(data.logged_at ?? new Date().toISOString()),
})

/**
 * The day a diary entry belongs to.
 *
 * Prefer the server's stored answer over re-deriving one. `instantToDay(logged_at)`
 * resolves in the *device's* zone, which stopped being the same question the moment
 * the day became a stored column: an entry filed on the 4th in New York, viewed from
 * Tokyo, re-derives as the 5th. Screens that then save that value move the entry.
 * The fallback covers responses from a server older than the column.
 */
export const entryDay = (e: { logged_on?: string; logged_at: string }): string =>
  e.logged_on || instantToDay(e.logged_at)

/**
 * The day a workout happened, from the offset recorded when it started.
 *
 * A workout stores an instant plus its offset rather than a day, so the local day is
 * recovered by applying one to the other. Reading the shifted value back in UTC is
 * correct precisely *because* the offset has already been applied — this is the one
 * place `slice(0, 10)` names a local day rather than a UTC one. Falls back to the
 * device zone for rows written before the offset existed.
 */
export const workoutDay = (w: { started_at: string; tz_offset_minutes?: number }): string => {
  if (w.tz_offset_minutes == null) return instantToDay(w.started_at)
  const shifted = new Date(new Date(w.started_at).getTime() + w.tz_offset_minutes * 60_000)
  return Number.isNaN(shifted.getTime()) ? instantToDay(w.started_at) : shifted.toISOString().slice(0, 10)
}

/** What a date reads as when we do not know it. Same mark `memberSince` already uses. */
export const UNKNOWN_DAY = '—'

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * A display format is a NAME, not a pattern. The pattern behind each name lives in the
 * catalog (`common.dateFormat.*`) because word order is part of a language: "Oct 10" is
 * "10 oct" in Spanish, and "8/1" is "1/8". Machine formats ('yyyy-MM-dd') are not copy and
 * stay plain date-fns calls at their sites.
 */
export type DateFormatName = keyof typeof en.common.dateFormat

// Imported from the subpath so Metro does not bundle every locale date-fns ships. English
// is date-fns's own default and needs no entry.
const DATE_LOCALES: Record<string, Locale> = { es }

/** A Date, drawn in the app language. Looked up when called, never at module load. */
export const formatDate = (d: Date, name: DateFormatName): string =>
  format(d, i18n.t(`common.dateFormat.${name}`), { locale: DATE_LOCALES[i18n.language] })

/**
 * An instant, drawn: the time alone when it falls on the reader's today, else the date
 * and time. Device zone on purpose: this answers "when, relative to me now", not which
 * day a row belongs to. An unreadable instant reads as unknown.
 */
export const formatInstant = (iso: string): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return UNKNOWN_DAY
  return formatDate(d, instantToDay(iso) === todayStr() ? 'time' : 'monthDayTime')
}

/**
 * A calendar day, drawn. The single point of truth for turning a `YYYY-MM-DD` into text
 * a person reads — the day equivalent of `formatNumber`, and the only place the idiom
 * `format(dayToLocalDate(x), pattern)` should appear.
 *
 * It exists because that idiom has no safe outcome when the day is unknown, and both of
 * its unsafe ones were observed in the running app. `dayToLocalDate` is not total: given
 * "NaN-NaN-NaN" (what `instantToDay` used to build from an unreadable instant) it yields
 * an Invalid Date and date-fns `format` throws RangeError, unmounting the whole route —
 * one bad row in a list of ten took the page down. Given `''` it is worse than that: the
 * components parse as 0, `new Date(0, -1, 1)` is a perfectly valid 1899, and the row
 * renders "Jan 1, 1900" as though it were the day the workout happened.
 *
 * A day we cannot read has to read as unknown. Validating the day STRING rather than the
 * resulting Date is what separates the two cases, since only one of them is NaN.
 */
export const formatDay = (day: string | null | undefined, name: DateFormatName): string => {
  if (!day || !DAY_RE.test(day)) return UNKNOWN_DAY
  const d = dayToLocalDate(day)
  // '2026-13-45' matches the shape but rolls over into another month; a day that does
  // not survive the round trip was never a real one.
  if (Number.isNaN(d.getTime()) || instantToDay(d.toISOString()) !== day) return UNKNOWN_DAY
  return formatDate(d, name)
}

/**
 * A day in a list that can reach back years: "Oct 12" this year, "Oct 12, 2024" before it.
 * A record or a past workout without its year reads as this year's.
 */
export const formatDayInYear = (day: string | null | undefined): string =>
  formatDay(day, day && day.slice(0, 4) === todayStr().slice(0, 4) ? 'monthDay' : 'monthDayYear')

/** The year to show beside a day, or '' when it is this year. */
export const otherYear = (day: string): string => (DAY_RE.test(day) && day.slice(0, 4) !== todayStr().slice(0, 4) ? day.slice(0, 4) : '')

/**
 * "August 2026" for the Settings → Member since row, or "—" when there is nothing real
 * to show.
 *
 * A present-but-meaningless timestamp has to read as unknown rather than be formatted
 * anyway. Go's zero time serialises as "0001-01-01T00:00:00Z", which is truthy and parses
 * fine, so a plain `created_at ? format(...) : '—'` rendered it — web showed "December 1"
 * and mobile "January 1" for a brand new account. The backend no longer sends it, but an
 * older server still can, and no real account predates Lyftr.
 *
 * Read in UTC on purpose. Unlike the day-scoped rows above, `created_at` is a bare
 * instant with no stored offset, so deriving the month from the reader's clock would move
 * someone's join date across a month boundary purely by travelling. The month name comes
 * from date-fns, so both apps render identically regardless of the Intl data the runtime
 * happens to ship.
 */
export const memberSince = (iso?: string): string => {
  if (!iso) return UNKNOWN_DAY
  const d = new Date(iso)
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000) return UNKNOWN_DAY
  return formatDate(new Date(d.getUTCFullYear(), d.getUTCMonth(), 1, 12), 'monthYearLong')
}

/**
 * Today / Yesterday for the diary's day picker, else the weekday and date. Looked up when
 * called so it follows a language switch; callers must render under useTranslation().
 */
export const relativeDayLabel = (day: string): string => {
  if (day === todayStr()) return i18n.t('common.day.today')
  if (day === daysAgoStr(1)) return i18n.t('common.day.yesterday')
  return formatDay(day, 'weekdayMonthDay')
}

/**
 * Today / Tomorrow for a day ahead, its weekday inside the coming week, else the weekday and date
 * (a week from now has today's name). Looked up when called, like relativeDayLabel.
 */
export const upcomingDayLabel = (day: string): string => {
  const ahead = daysBetween(todayStr(), day)
  if (ahead === 0) return i18n.t('common.day.today')
  if (ahead === 1) return i18n.t('common.day.tomorrow')
  return formatDay(day, ahead < 7 ? 'weekdayLong' : 'weekdayMonthDay')
}

/** The name a quick-start workout gets: "Workout — Oct 10". Stored, so never re-translated. */
export const defaultWorkoutName = (now: Date = new Date()): string =>
  i18n.t('workouts.defaultName', { date: formatDate(now, 'monthDay') })
