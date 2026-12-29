// What a call is filled in with on its way out. The server's client uses these, and so does whatever
// answers in its place, so the same call files an entry under the same day wherever it lands
// (docs/guides/time.md: a row records its own day).
import { utcOffsetMinutes, withLoggedOn } from './dateUtils'

/** The lengths a call takes when it names none. */
export const EXERCISE_PAGE_SIZE = 50
export const EXERCISE_HISTORY_LIMIT = 20
export const FOOD_HISTORY_DAYS = 30
export const FOOD_SEARCH_LIMIT = 20

/** A saved or edited workout records the offset it happened at. A caller that names the field is
 *  taken at its word, undefined included: a queued workout replays the gym's offset, and an edit of
 *  a row from before the column must not claim the place where the editing happened. */
export const stampWorkout = (data: any) =>
  'tz_offset_minutes' in (data ?? {}) ? data : { ...data, tz_offset_minutes: utcOffsetMinutes(data?.started_at) }

/** One part of a finished workout: the offset goes only with a moved start. */
export const stampWorkoutInfo = <T extends { started_at?: string; tz_offset_minutes?: number }>(data: T): T =>
  data.started_at && !('tz_offset_minutes' in data) ? { ...data, tz_offset_minutes: utcOffsetMinutes(data.started_at) } : data

/** A weigh-in carries the day it is filed under. */
export const stampWeight = withLoggedOn

/** A food entry carries its day, and the offset that gives its local hour. */
export const stampFood = (data: any) =>
  ({ ...stampWeight(data), tz_offset_minutes: data.tz_offset_minutes ?? utcOffsetMinutes(data.logged_at) })

/** A page of the exercise list is this long unless the call says otherwise. */
export const exercisePage = <T extends object>(params?: T) => ({ limit: EXERCISE_PAGE_SIZE, ...params })
