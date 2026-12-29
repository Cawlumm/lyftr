import { weekStartOf, addDays, type SessionOwner } from '@lyftr/shared'
import type { RackDay } from '../components/dashboard/week'
import { storage } from './storage'

// The week's rack as Home last drew it, kept on the phone, so the page after a workout can fill
// today's peg with no signal. It belongs to one account on one server.
const WEEK_KEY = 'lyftr_week'
// Every day ever trained, for the stack on that page: the app may have been opened again in the middle
// of the workout, and Home not at all.
const DAYS_KEY = 'lyftr_days_trained'

const same = (a: SessionOwner, b: SessionOwner) => a.user_id === b.user_id && a.server_url === b.server_url

export async function keepWeek(owner: SessionOwner, days: RackDay[]): Promise<void> {
  await storage.set(WEEK_KEY, JSON.stringify({ owner, days })).catch(() => {})
}

export async function keepDaysTrained(owner: SessionOwner, days: string[]): Promise<void> {
  await storage.set(DAYS_KEY, JSON.stringify({ owner, days })).catch(() => {})
}

/** Null when none are held for this account, which is not the same as no day. */
export async function daysTrained(owner: SessionOwner | null): Promise<string[] | null> {
  try {
    const kept = JSON.parse((await storage.get(DAYS_KEY)) ?? 'null') as { owner: SessionOwner; days: string[] } | null
    if (kept && owner && same(kept.owner, owner) && Array.isArray(kept.days)) return kept.days
  } catch {
    // An unreadable copy is no copy.
  }
  return null
}

/** Today's week; seven empty days when none is held for it. */
export async function weekOnPhone(owner: SessionOwner | null, today: string): Promise<RackDay[]> {
  const monday = weekStartOf(today)
  try {
    const kept = JSON.parse((await storage.get(WEEK_KEY)) ?? 'null') as { owner: SessionOwner; days: RackDay[] } | null
    if (kept && owner && same(kept.owner, owner) && kept.days.length === 7 && kept.days[0].day === monday) return kept.days
  } catch {
    // An unreadable copy is no copy.
  }
  return Array.from({ length: 7 }, (_, i): RackDay => ({ day: addDays(monday, i), how: 'none', groups: [] }))
}

/** The week with a just finished workout on its day, on top of what was done there before. */
export const withFinished = (week: RackDay[], day: string, groups: number[]): RackDay[] =>
  week.map((d) => {
    if (d.day !== day) return d.how === 'plan' ? { ...d, how: 'later' } : d
    return { day, how: 'done', ...(d.colour !== undefined && { colour: d.colour }), groups: [...(d.how === 'done' ? d.groups : []), ...groups] }
  })

const platesDone = (d: RackDay) => (d.how === 'done' ? d.groups.reduce((a, b) => a + b, 0) : 0)

/** The week with what a fuller reading has of its days. A day never loses a plate to it. */
export const filledWeek = (week: RackDay[], fuller: RackDay[]): RackDay[] =>
  week.map((d) => {
    const f = fuller.find((x) => x.day === d.day)
    return f && f.how === 'done' && platesDone(f) >= platesDone(d) ? f : d
  })
