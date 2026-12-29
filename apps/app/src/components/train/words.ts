// Words History, Plan and a program share.
import { displayWeight, formatNumber, formatSet, type PlannedLift, type weightShort } from '@lyftr/shared'

/** The duration mask's digits (`h mm ss`, filled from the right) as a clock: 14:15, 1:02:09. */
export function clock(digits: string): string {
  const d = digits.padStart(3, '0')
  const s = d.slice(-2)
  const m = d.slice(-4, -2)
  const h = d.slice(0, -4)
  return h ? `${h}:${m.padStart(2, '0')}:${s}` : `${Number(m)}:${s}`
}

type T = (key: never, opts?: Record<string, unknown>) => string

/** What a planned lift asks for, as the line under its name: the amount, then the weight. */
export function liftFigures(l: PlannedLift, unit: ReturnType<typeof weightShort> | '', t: T, distanceUnit?: string): [string, string] {
  const sets = t('common.count.sets' as never, { count: l.sets })
  if (l.first) return [sets, formatSet(l.first, { unit, distanceUnit, t: t as never })]
  return [l.reps === null ? sets : t('train.lift' as never, { sets: l.sets, reps: l.reps }), l.weight && unit ? weightText(l.weight, unit) : '']
}

export const weightText = (lbs: number, unit: ReturnType<typeof weightShort>) => `${formatNumber(displayWeight(lbs, unit), { decimals: 2 })} ${unit}`
