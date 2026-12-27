import { dayToInstant, entryDay, relativeDayLabel, daysBetween, todayStr, formatDay, type WeightLog } from '@lyftr/shared'
import { client } from './lyftr'

/** The second weigh-in of a day, taken for the first one: the entry keeps its place. */
export const replaceWeighIn = (old: WeightLog, lbs: number, notes: string) =>
  client.weightAPI.update(old.id, { weight: lbs, notes: notes.trim() || (old.notes ?? ''), logged_at: dayToInstant(entryDay(old), old.logged_at) })

/** How a weigh-in's day is named in a list: Today, Yesterday, the weekday, then the date. */
export function weighInDay(day: string): string {
  const ago = daysBetween(day, todayStr())
  if (ago < 2) return relativeDayLabel(day)
  if (ago < 7) return formatDay(day, 'weekdayLong')
  return formatDay(day, day.slice(0, 4) === todayStr().slice(0, 4) ? 'monthDayLong' : 'monthDayYear')
}

/** When in its day it was weighed, or null: noon on the dot is what an unknown time is filed as. */
export function weighInTime(iso: string): Date | null {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  return at.getHours() === 12 && !at.getMinutes() && !at.getSeconds() && !at.getMilliseconds() ? null : at
}
