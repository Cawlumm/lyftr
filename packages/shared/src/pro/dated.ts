// Which change a day has. Of all the rules only this and comeback.ts are read by the phone's own store
// (phone/weekChange.ts), so nothing heavier may come in here.

import type { Program } from '../types'
import { addDays, daysBetween } from '../utils/dateUtils'
import { isDayStartable, workoutDays } from '../utils/programUtils'
import { weekStartOf } from '../utils/weekPlan'
import { easeSteps, weekBack } from './comeback'
import type { Change } from './types'

/** The change that holds on a day; the one agreed to last where two do. */
export const activeChange = (changes: readonly Change[], today: string): Change | null =>
  changes.filter((c) => !c.step && !c.ended && c.from <= today && today <= c.to).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0] ?? null

/** The workouts of a plan a week can hold. */
export const startable = (program: Pick<Program, 'days'>) => workoutDays(program as Program).filter(isDayStartable).length
/** The workouts a week back takes before the next one comes. */
export const needOf = (program: Pick<Program, 'days'>) => Math.min(2, Math.max(1, startable(program)))

/** The last day of the week that is meant. On a Sunday that is the week to come: nobody changes a week
 *  for the few hours it has left. */
export const changeEnds = (today: string): string => addDays(weekStartOf(addDays(today, 1)), 6)


/** The changes as the calendar reads them. The weeks back are kept as a list and come in turn: the next
 *  one once this one was trained (comeback.ts weekBack), otherwise the same again. `trained` are the days
 *  of the plan's workouts. */
export function dated(held: readonly Change[], trained: readonly string[], today: string, program: Pick<Program, 'days'>): Change[] {
  const out = held.filter((c) => !c.step)
  const days = [...trained].sort()
  const end = changeEnds(today)
  const need = needOf(program)
  for (const at of new Set(held.filter((c) => c.step).map((c) => c.at))) {
    const first = held.find((c) => !c.step && c.at === at && c.back)
    if (!first?.back) continue
    const { began, away, since, week: from } = first.back
    const steps = held.filter((c) => c.step && c.at === at)
    const stays = steps.find((c) => c.stays)
    const last = 1 + Math.max(from, ...steps.filter((c) => !c.stays).map((c) => c.back?.week ?? 0))
    const stepOf = (n: number) => steps.find((c) => !c.stays && c.back?.week === n) ?? first
    // A week with fewer workouts and the plan's own weight may follow the lighter ones.
    const lighter = first.back.lifts ? last : Math.min(last, easeSteps(away).length)
    for (let monday = addDays(weekStartOf(first.to), 7); monday <= end; monday = addDays(monday, 7)) {
      if (steps.every((c) => c.ended && c.ended < monday)) break
      // Away again for so long that this way back is too short: it is over, and a longer one is offered.
      const done = days.filter((d) => d >= began && d < monday).pop()
      const pause = done ? daysBetween(done, monday) : daysBetween(began, monday) + (since ? 0 : away)
      const [was, now] = [easeSteps(away)[0], easeSteps(pause)[0]]
      if (now && (now.share < was.share || (now.fresh && !was.fresh))) break
      const week = weekBack(began, days, monday, last, { need }, from)
      const { step: _, week_days, ...change } = week < last ? stepOf(week) : stays ?? stepOf(lighter - 1)
      out.push({
        ...change, from: monday, to: addDays(monday, 6),
        ...(week < last && week_days != null && { week_days }),
        ...(week >= lighter && !stays && { hold: stepOf(lighter - 1).days }),
      })
    }
  }
  return out
}
