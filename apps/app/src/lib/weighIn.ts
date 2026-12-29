import { dayToInstant, entryDay, relativeDayLabel, daysBetween, latestWeighIn, mergePendingWeights, todayStr, formatDay, type WeightLog } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useServerStore } from './lyftr'

/** The second weigh-in of a day, taken for the first one: the entry keeps its place. */
export const replaceWeighIn = (old: WeightLog, lbs: number, notes: string) =>
  client.weightAPI.update(old.id, { weight: lbs, notes: notes.trim() || (old.notes ?? ''), logged_at: dayToInstant(entryDay(old), old.logged_at) })

const waitingFor = (day: string) => {
  const userId = useAuthStore.getState().user?.id ?? -1
  return mergePendingWeights([], useLogOutbox.getState().entries, useServerStore.getState().serverUrl, userId)
    .pending.filter((e) => e.state === 'pending' && e.payload.logged_on === day)
}

/**
 * The weigh-in a day holds, whether or not it is on screen: what waits on this phone for it (id -1),
 * else the server's row other than `except`. Rejects when the server gave no answer, or none within
 * `wait` ms where one is given; without it the client's own limit is the only one.
 */
export async function weighInOn(day: string, { except, wait }: { except?: number; wait?: number } = {}): Promise<WeightLog | undefined> {
  const waiting = latestWeighIn(waitingFor(day), undefined)
  if (waiting) return waiting
  const asked = client.weightAPI.list({ from: day, to: day, limit: 2 })
  const rows = await (wait === undefined ? asked : within(asked, wait))
  return (rows ?? []).find((l) => l.id !== except && entryDay(l) === day)
}

const within = <T>(answer: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms) })
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

/** Takes away what waits for a day, so it is not uploaded over a weigh-in moved there since. */
export async function dropWaiting(day: string): Promise<void> {
  for (const e of waitingFor(day)) await useLogOutbox.getState().remove(e.client_id).catch(() => {})
}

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
