// When to remind, as a pure function of what is kept and what the rules say. Days and clock times
// are the phone's own words ("2027-03-28", "08:00"), so a time zone or a clock change moves
// nothing here: the phone reads them where it is.
import { addDays, utcOffsetMinutes, workoutDay } from '@lyftr/shared'
import { nextFor, type Input } from '@lyftr/shared/src/pro/goals/next'
import { minutesOf } from './words'

export interface ReminderInput extends Omit<Input, 'state' | 'today' | 'now' | 'tz_offset_minutes'> {
  state: Input['state'] | undefined
  /** Asked for, and not switched off. */
  on: boolean
  time: string
  now: { day: string; time: string }
  /** When it was switched on or the goal begun: nothing is looked for before it. */
  since: { day: string; time: string }
  /** Today's session is under way. */
  running: boolean
  /** null while the store has not said. */
  pro: boolean | null
}

export interface Planned {
  /** 'due': the day a session is due. 'again': a week after it, the one more time. */
  kind: 'due' | 'again'
  day: string
  time: string
  minutes: number
}

// A due day is never further off than the rest of one week.
const LOOK = 14
const AGAIN = 7

const instant = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString()

/**
 * At most two: the next day a session is due after the last one, and a week after that. Both are
 * counted from the last session, never from today, so a day missed is not asked about again and
 * after the second there is silence until the next session.
 */
export function planReminders(input: ReminderInput): Planned[] {
  const { state, on, time, now, since, running, pro, workouts, moveOf, others } = input
  if (!on || !state) return []
  const starts = new Set((state.sessions ?? []).map((s) => Date.parse(s.started_at)))
  const done = workouts.filter((w) => starts.has(Date.parse(w.started_at))).map(workoutDay).sort()
  const last = done[done.length - 1]
  // Switched on after that day's time: the day is not held against them.
  let from = since.time >= time ? addDays(since.day, 1) : since.day
  if (last && addDays(last, 1) > from) from = addDays(last, 1)
  if (running && from <= now.day) from = addDays(now.day, 1)

  // The rest rules count in hours too: as they will stand when the reminder comes.
  const on_ = (day: string) => nextFor({ state, workouts, today: day, moveOf, others, now: instant(day, time), tz_offset_minutes: utcOffsetMinutes(instant(day, time)) })
  // Only a "no" from the store ends them, as on the climb.
  const open = (next: ReturnType<typeof on_>) => next.free.open || pro !== false
  const ahead = (day: string) => day > now.day || (day === now.day && time > now.time)

  for (let i = 0; i < LOOK; i++) {
    const day = addDays(from, i)
    const next = on_(day)
    if (next.kind !== 'session') return []
    if (next.due !== 'due') continue
    const minutes = minutesOf(next.blocks)
    const planned: Planned[] = []
    if (ahead(day) && open(next)) planned.push({ kind: 'due', day, time, minutes })
    const later = addDays(day, AGAIN)
    if (ahead(later) && open(on_(later))) planned.push({ kind: 'again', day: later, time, minutes })
    return planned
  }
  return []
}
