// What a changed day says about itself, in words. The rules hand over codes and no copy.
import {
  activeSessionExercisesForDay, plannedLifts, shortExerciseName, weightShort,
  type ProgramDay, type ProgramExercise,
} from '@lyftr/shared'
import type { TFunction } from 'i18next'
import { liftKey, type ChangedDay, type Reason } from '@lyftr/shared/src/pro/types'
import { liftFigures, weightText } from '../train/words'

type T = TFunction
type Unit = ReturnType<typeof weightShort> | ''

/** "3 × 8 · 40 kg", for one lift as planned or changed. */
export function figures(lift: ProgramExercise, unit: Unit, t: T): string {
  const [planned] = plannedLifts(activeSessionExercisesForDay({ exercises: [lift] } as ProgramDay))
  return liftFigures(planned, unit, t as never).filter(Boolean).join(' · ')
}

export const nameOf = (lift: ProgramExercise | undefined): string => shortExerciseName(lift?.exercise?.name ?? '')

/** Days put together mix the lifts of several, so the plan's own names would say something else than
 *  what is in them: they are numbered, unless all of one is from its own day. `all` are the change's days. */
export function named<D extends ProgramDay>(day: D, all: readonly ChangedDay[], t: T): D {
  const { covers, own } = day as unknown as Partial<ChangedDay>
  const at = covers && !own ? all.filter((d) => d.once && !d.own).findIndex((d) => d.covers.some((key) => covers.includes(key))) : -1
  return at < 0 ? day : { ...day, name: t('fit.workout', { number: at + 1 }) }
}

export interface LiftLine {
  key: string
  /** Empty, with `what`, for a line that only says what is left out: the sentence names it. */
  name: string
  what: string | null
  was?: string
  why: string[]
}

function sentence(r: Reason, planned: Map<string, ProgramExercise>, unit: Unit, t: T, shorter: boolean): string | null {
  const name = nameOf(planned.get(r.lift))
  switch (r.code) {
    case 'swapped': return t('fit.why.swapped', { name })
    case 'capped': return unit ? t('fit.why.capped', { weight: weightText(r.to?.weight ?? 0, unit) }) : null
    case 'sets_cut': return t(shorter ? 'fit.why.setsCut' : 'fit.why.setsCutDays')
    case 'paired': return t('fit.why.paired')
    case 'second': return t('fit.why.second')
    case 'not_done_lately': return t('fit.why.notLately', { count: r.days ?? 0 })
    default: return null
  }
}

export const startsLight = (days: readonly ChangedDay[]): boolean => days.some((d) => d.why.some((r) => r.code === 'start_light'))

/** The lifts of a changed day, then what was left out of it, each with its reasons. `plan` are the
 *  program's own days, which "was" is read from. `shorter`: a time was asked for. That weights are to
 *  be found is said once over the days (`startsLight`), not under every lift. */
export function linesOf(day: ChangedDay, plan: ProgramDay[], unit: Unit, t: T, shorter = false): LiftLine[] {
  const planned = new Map(plan.flatMap((d) => d.exercises ?? []).map((l) => [liftKey(l), l]))
  const said = (key: string) => [...new Set(day.why.filter((r) => r.lift === key).flatMap((r) => sentence(r, planned, unit, t, shorter) ?? []))]
  // The reasons of a swapped lift are kept under the plan's own lift.
  const shown = new Set<string>()
  const lines: LiftLine[] = day.exercises.map((lift, i) => {
    const key = lift.standsFor ?? liftKey(lift)
    shown.add(key)
    const what = figures(lift, unit, t)
    const before = planned.get(key)
    const was = before && !lift.standsFor ? figures(before, unit, t) : what
    return { key: `${key}-${i}`, name: nameOf(lift), what, ...(was !== what && { was }), why: said(key) }
  })
  // A lift the plan has twice is done here after all when its other row is.
  const here = new Set(day.exercises.map((l) => l.exercise_id))
  // A stand-in left out has a key of its own: its row says which of the plan's lifts that was.
  const rows = new Map([...planned].map(([key, l]) => [key.split(':')[0], l]))
  const left = (code: Reason['code']) => [...new Set(day.why.filter((r) => r.code === code && !shown.has(r.lift) && !here.has(r.exercise_id))
    .map((r) => nameOf(planned.get(r.lift) ?? rows.get(r.lift.split(':')[0]))).filter(Boolean))]
  const out = [
    ...(left('missing').length ? [t('fit.why.missing', { names: left('missing').join(', ') })] : []),
    ...(left('dropped').length ? [t('fit.why.dropped', { names: left('dropped').join(', ') })] : []),
    ...(left('waits').length ? [t('fit.why.waits', { names: left('waits').join(', ') })] : []),
  ]
  if (out.length) lines.push({ key: 'out', name: '', what: null, why: [...new Set(out)] })
  return lines
}
