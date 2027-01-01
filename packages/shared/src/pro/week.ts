// The changed week as a screen needs it: what is asked before any wish (lighter after a break), the
// days a wish makes of that, what is kept and undone, what of it is still to do, and what a workout
// started from one may have filled in. Nothing here reads a clock, storage or the network.

import type { ActiveSessionExercise, Exercise, Program, ProgramExercise, ProgramSet } from '../types'
import { addDays, daysBetween, workoutDay } from '../utils/dateUtils'
import { fillFromLast, type LastTimes } from '../utils/lastSets'
import { isDayStartable, workoutDays } from '../utils/programUtils'
import type { Roles } from '../utils/roles'
import { DEFAULT_DAYS_PER_WEEK, weekStartOf } from '../utils/weekPlan'
import { halfOf, lastDone, planned, thisWeek } from './ahead'
import { AWAY_HALF, easeSteps, FRESH, lastBreak, mostWorkouts, type Break, type EaseStep } from './comeback'
import { activeChange, changeEnds, dated, needOf, startable } from './dated'
import { changeWeek, keepChange } from './different'
import { keepHeaviest, lighter, sameWeight } from './step'
import {
  keyOf, liftKey, type AheadDay, type Change, type ChangedDay, type ChangedLift, type Gear, type Key, type Reason, type Trained, type Wish,
} from './types'
import { wholeExercise } from './weekDoc'

/** A changed day. After a break that began to end on `began`: `ease` is the share of a weight from before
 *  that day it may be filled with. */
export type ShownDay = ChangedDay & { ease?: number; began?: string }

export { activeChange, changeEnds, dated }

export interface Base {
  /** The plan with this week's days: the plan itself, or lighter ones after a break. */
  program: Program
  back: NonNullable<Change['back']> | null
}

/** The days each change really held, newest first: what was trained under it is read by it. */
const asPast = (changes: readonly Change[]): Change[] => changes
  .map((c) => (c.ended && c.ended < c.to ? { ...c, to: c.ended } : c))
  .filter((c) => !c.step && c.from <= c.to)
  .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))

const downTo = (n: number, step: number, least: number) => Math.max(Math.min(n, least), Math.floor((n + 1e-6) / step) * step)

/** In the first two weeks back no set asks for fewer: low repetitions are heavy ones. */
const LEAST_REPS = 5
/** With a weight the person has to find first. */
const LEAST_REPS_FRESH = 8

/** A lift as one week back asks it, the first being 0. */
function eased(lift: ProgramExercise, step: EaseStep, week: number, lifted: number | undefined, gear: Gear): ChangedLift {
  const { kind, weight: top, reps } = planned(lift)
  const all = lift.sets ?? []
  const kept = step.half ? keepHeaviest(all, halfOf(all.length)) : all
  // One long set cannot lose a set: it is half as long instead.
  const share = kind === 'none' && step.half && all.length === 1 ? step.share / 2 : step.share
  const equipment = lift.exercise?.equipment
  const bare = kind === 'reps' || (kind === 'hold' && !(top > 0))
  const fresh = !!step.fresh && !bare && kind !== 'none'
  if (share >= 1 && !fresh) return kept === all ? lift : { ...lift, sets: kept }
  const floor = fresh ? LEAST_REPS_FRESH : week < 2 ? LEAST_REPS : 1
  // More repetitions than planned take a lighter weight still.
  const more = kind === 'weight' && reps > 0 && reps < floor ? (1 + reps / 30) / (1 + floor / 30) : 1
  const now = lighter(lifted && top > 0 ? Math.min(lifted, top) : top || lifted || 0, share * more, equipment, gear)
  const sets = kept.map((s): ProgramSet => {
    const { suggested_reps: _, suggested_weight: __, suggested_is_pr: ___, ...set } = s
    const isTop = sameWeight(s.target_weight || 0, top)
    const least = Math.min(s.target_reps || 0, LEAST_REPS)
    return {
      ...set,
      // A ramp set comes down with its lift and never stands above the top set.
      target_weight: fresh ? 0 : bare ? s.target_weight : isTop ? now : Math.min(lighter(s.target_weight, share * more, equipment, gear), now),
      ...(kind === 'weight' && s.target_reps && { target_reps: Math.max(s.target_reps, floor) }),
      // What has no weight to take off comes down in what is done.
      ...(kind === 'reps' && s.target_reps && { target_reps: Math.max(downTo(s.target_reps * share, 1, 1), least === LEAST_REPS ? least : 1) }),
      ...((kind === 'hold' && bare || kind === 'none') && s.target_duration && { target_duration: downTo(s.target_duration * share, s.target_duration > 300 ? 30 : 5, 5) }),
      ...(s.target_distance && { target_distance: downTo(s.target_distance * share, s.target_distance >= 1000 ? 100 : 10, 10) }),
    }
  })
  return { ...lift, sets, ...(fresh && { light: true as const }) }
}

const usualWeek = (program: Pick<Program, 'days'>, perWeek: number | null | undefined) =>
  perWeek || Math.min(startable(program), 7) || DEFAULT_DAYS_PER_WEEK

/** The days one of the plan's own workouts was done. */
const linkedDays = (program: Program, history: readonly Trained[]): string[] => {
  const ids = new Set((program.days ?? []).map((d) => d.id))
  return history.filter((w) => w.program_day_id != null && ids.has(w.program_day_id)).map(workoutDay)
}

interface BaseAsked {
  /** Every change kept for this program, `dated`. */
  past?: readonly Change[]
  /** Where a change already kept says the person stands. */
  back?: Change['back']
  perWeek?: number | null
}

interface WayBack {
  back: NonNullable<Change['back']>
  /** The easier weeks there are, from 0. */
  weeks: number
  /** Some of the old weights are too old to go by, also once those weeks are done. */
  fresh: boolean
  plan: (week: number) => { program: Program; share?: number }
}

/** The way back into the plan, or null. What counts is this plan: a push-up goal kept up all winter is
 *  no squat. A lift left out much longer than the rest has a longer way of its own, and one left out
 *  alone has one too. */
function wayBack(program: Program, history: readonly Trained[], gear: Gear, today: string, { past = [], back: kept, perWeek }: BaseAsked): WayBack | null {
  const began = kept?.began ?? today
  const seen = history.filter((w) => (kept ? workoutDay(w) < began : workoutDay(w) <= today))
  const lifts = (program.days ?? []).flatMap((d) => d.exercises ?? [])
  const inPlan = new Set(lifts.map((l) => l.exercise_id))
  const dayIds = new Set((program.days ?? []).map((d) => d.id))
  const days = (is: (w: Trained) => boolean) => seen.filter(is).map(workoutDay).sort()
  const did = (w: Trained, id: number) => (w.exercises ?? []).some((e) => e.exercise_id === id && (e.sets ?? []).some((s) => !s.is_warmup))
  const person = kept ? (kept.lifts ? null : kept)
    : lastBreak(days((w) => (w.program_day_id != null && dayIds.has(w.program_day_id)) || (w.exercises ?? []).some((e) => inPlan.has(e.exercise_id))), today, { need: needOf(program) })

  // A lift comes round once in a round of the plan, which may take more than a week.
  const count = Math.max(1, startable(program))
  const least = 7 * Math.ceil(count / Math.min(count, usualWeek(program, perWeek))) + 7
  const own = new Map([...inPlan].map((id) => [id, lastBreak(days((w) => did(w, id)), began, { need: 1, least })]))
  const reads = new Map<string, ReturnType<typeof lastDone>>()
  // What was done since coming back was lighter on purpose: the way back goes by what was before.
  const before = (since: string | undefined) => {
    const cut = since ?? ''
    if (!reads.has(cut)) reads.set(cut, lastDone(program, asPast(past), since ? seen.filter((w) => workoutDay(w) < since) : seen, gear, since ?? began))
    return reads.get(cut)!
  }
  const ways = new Map<ProgramExercise, { away: number; from: number; since?: string }>()
  for (const lift of lifts) {
    const mine = own.get(lift.exercise_id)
    if (person) ways.set(lift, { away: mine && mine.away >= person.away + AWAY_HALF ? mine.away : person.away, from: 0, since: person.since })
    else if (mine) ways.set(lift, { away: mine.away, from: mine.week, since: mine.since })
  }
  if (!ways.size) return null

  const all = [...ways.values()]
  // One easier week is no way from three workouts to six: four come first, at the plan's own weight.
  const between = !!person && easeSteps(person.away).length === 1 && usualWeek(program, perWeek) > mostWorkouts(1)
  return {
    back: kept ?? {
      ...(person ?? { away: Math.max(...all.map((w) => w.away)), week: 0, lifts: true as const }), began,
    },
    weeks: Math.max(...all.map((w) => easeSteps(w.away).length - w.from)) + (between ? 1 : 0),
    fresh: all.some((w) => easeSteps(w.away).some((s) => s.fresh)),
    plan: (week) => ({
      ...(person && { share: (easeSteps(person.away)[week] ?? FRESH).share }),
      program: {
        ...program,
        days: (program.days ?? []).map((day): AheadDay => {
          const why: Reason[] = []
          const exercises = (day.exercises ?? []).map((lift) => {
            const way = ways.get(lift)
            const steps = way ? easeSteps(way.away) : []
            const at = week + (way?.from ?? 0)
            const step = steps[at] ?? (steps[0]?.fresh ? FRESH : undefined)
            if (!way || !step) return lift
            const next = eased(lift, step, at, before(way.since).get(liftKey(lift))?.weight, gear)
            if (next === lift) return lift
            const reason = { lift: liftKey(lift), exercise_id: lift.exercise_id }
            const values = (l: ProgramExercise) => ({ weight: planned(l).weight, reps: planned(l).reps, sets: l.sets.length })
            if (step !== FRESH) {
              why.push({ ...reason, code: person && way.away === person.away ? 'back' : 'not_done_lately', from: values(lift), to: values(next), days: way.away })
            }
            if (next.light) why.push({ ...reason, code: 'start_light' })
            return next
          })
          return why.length ? { ...day, exercises, why } : day
        }),
      },
    }),
  }
}

/** The heaviest set of each exercise from a day on. */
function heaviestSince(history: readonly Trained[], from: string): Map<number, number> {
  const out = new Map<number, number>()
  for (const w of history) {
    if (workoutDay(w) < from) continue
    for (const e of w.exercises ?? []) for (const s of e.sets ?? []) {
      if (!s.is_warmup) out.set(e.exercise_id, Math.max(out.get(e.exercise_id) ?? 0, s.weight || 0))
    }
  }
  return out
}

/** The changes with the end of a way back read by what was lifted: a lift gets the plan's weight again
 *  once it was done at its last easier one, and stays there until then, or at what was done since if
 *  that is more. `changes` are `dated`; without `history` nothing counts as done. */
export function heldBack(program: Program, changes: readonly Change[], history: readonly Trained[], gear: Gear): Change[] {
  if (!changes.some((c) => c.hold)) return [...changes]
  const plan = new Map((program.days ?? []).flatMap((d) => d.exercises ?? []).map((l) => [liftKey(l), l]))
  return changes.flatMap((change) => {
    if (!change.hold || !change.back) return [change]
    const done = heaviestSince(history, change.back.began)
    const held = new Map<Key, ChangedLift>()
    for (const day of change.hold) for (const lift of day.exercises) {
      const key = liftKey(lift)
      const now = plan.get(key)
      const why = day.why.find((r) => r.lift === key && (r.code === 'back' || r.code === 'not_done_lately'))
      const top = now ? planned(now).weight : 0
      const easy = planned(lift)
      if (!now || !why || !(top > 0) || !(easy.weight > 0)) continue
      const steps = easeSteps(why.days ?? change.back.away)
      const target = planned(eased(now, steps[steps.length - 1], steps.length - 1, undefined, gear)).weight
      const did = done.get(lift.exercise_id) ?? 0
      if (did >= target || sameWeight(did, target)) continue
      const weight = Math.min(top, Math.max(easy.weight, did))
      held.set(key, {
        ...now,
        sets: now.sets.map((s) => ({
          ...s,
          target_weight: sameWeight(s.target_weight || 0, top) ? weight : Math.min(s.target_weight, weight),
          ...(s.target_reps && { target_reps: Math.max(s.target_reps, easy.reps) }),
        })),
      })
    }
    const days = change.days.flatMap((day) => {
      const stays = day.exercises.some((l) => held.has(liftKey(l)))
      // A week that also asks for fewer workouts is one of its own, with nothing held too.
      if (!stays && change.week_days == null) return []
      const exercises = day.exercises.map((l) => held.get(liftKey(l)) ?? plan.get(liftKey(l)) ?? l)
      return [{ ...day, exercises, why: day.why.filter((r) => held.has(r.lift)) }]
    })
    return days.length ? [{ ...change, days }] : []
  })
}

/** The way back is over for good: every lift was done at its last easier weight. */
export const backDone = (held: readonly Change[], today: string): Change[] =>
  held.map((c) => (c.step && !c.stays && !c.ended ? { ...c, ended: today } : c))

export function weekBase(program: Program, history: readonly Trained[], gear: Gear, today: string, asked: BaseAsked = {}): Base {
  const at = wayBack(program, history, gear, today, asked)
  return at ? { program: at.plan(at.back.week).program, back: at.back } : { program, back: null }
}

/** Two weeks or more since the plan was trained: the moment to offer an easier start. `trained` are the
 *  days of its workouts, the ones waiting to upload too. */
export function awayNow(program: Pick<Program, 'days'>, trained: readonly string[], today: string): Break | null {
  const days = trained.filter((d) => d <= today).sort()
  const last = days[days.length - 1]
  return last && daysBetween(last, today) >= AWAY_HALF ? lastBreak(days, today, { need: needOf(program) }) : null
}

const daysSince = (trained: readonly string[], from: string, today: string) => new Set(trained.filter((d) => d >= from && d <= today)).size

/** The workouts still to come in the week that is meant: the days a week, less the ones trained. */
export function leftThisWeek({ program, trained, perWeek, today }: {
  program: Program
  /** The days of every workout. */
  trained: readonly string[]
  perWeek?: number | null
  today: string
}): number {
  const done = daysSince(trained, weekStartOf(addDays(today, 1)), today)
  return Math.max(0, Math.min(startable(program), usualWeek(program, perWeek) - done))
}

/** The most workouts to ask for instead of `left`: fewer, and with a day between them. */
export const mostFewer = (left: number, today: string): number =>
  Math.min(left - 1, Math.ceil((daysBetween(today, changeEnds(today)) + 1) / 2))

export interface PlanAsk {
  /** With the days done this round marked, covered ones too. */
  program: Program
  wish: Wish
  history: readonly Trained[]
  /** The days of workouts not in `history` yet. */
  waiting?: readonly string[]
  have: readonly Exercise[]
  gear: Gear
  today: string
  roles: Roles
  experience?: string
  /** Workouts a week, from the settings. */
  perWeek?: number | null
  /** Every change kept for this program, as it is kept. */
  held?: readonly Change[]
  /** The days trained under the change that holds. */
  done?: ReadonlySet<number>
}

export interface Preview extends Base {
  days: ShownDay[]
  /** Workouts that were still to come without this. */
  left: number
  /** The whole wish: what was asked before in this week too. */
  wish: Wish
  /** How many of `days` are this week's; the others come after it. */
  now: number
  /** The last day of the week that is meant. */
  until: string
  /** Easier weeks to come after this one. */
  more: number
  /** What to keep when it is agreed to: this week, and the weeks back that follow it. */
  changes: Change[]
}

/** The wish with what this week was already changed for. The later word on one thing stands. */
function added(wish: Wish, active: Change | null, done: ReadonlySet<number>): Wish {
  if (!active?.wish) return wish
  const before = { ...active.wish }
  if (wish.place) delete before.upTo
  const open = active.days.filter((d) => d.once && !done.has(d.id!)).length
  if (open) before.days = open
  else delete before.days
  return { ...before, ...wish }
}

function withLifts(program: Program, change: Change): Program {
  const lifts = new Map(change.days.flatMap((d) => d.exercises).map((l) => [liftKey(l), l]))
  return { ...program, days: (program.days ?? []).map((d) => ({ ...d, exercises: (d.exercises ?? []).map((l) => lifts.get(liftKey(l)) ?? l) })) }
}

/** The days a wish makes of this week, and the weeks back after it. */
export function previewWeek(ask: PlanAsk): Preview {
  const { history, have, gear, today, roles, experience, perWeek, done = new Set() } = ask
  const until = changeEnds(today)
  const held = heldBack(ask.program, dated(ask.held ?? [], [...linkedDays(ask.program, history), ...(ask.waiting ?? [])], today, ask.program), history, gear)
  // What is kept for the week that is meant, which on a Sunday is not the one that holds today.
  const active = activeChange(held, until)
  // Lifts that stay lighter after the easier weeks do so in what is made of the week too.
  const program = active?.hold ? withLifts(ask.program, active) : ask.program
  const kept = active?.hold && active.week_days == null ? undefined : active?.back
  const wish = added(ask.wish, active, done)
  const at = wayBack(program, history, gear, today, { past: held, back: kept, perWeek })
  const person = !!at && !at.back.lifts
  const usual = usualWeek(program, perWeek)
  const trained = [...history.map(workoutDay), ...(ask.waiting ?? [])]
  const already = daysSince(trained, weekStartOf(addDays(today, 1)), today)
  const all = leftThisWeek({ program, trained, perWeek, today })
  const left = person ? Math.min(all, Math.max(0, mostWorkouts(at!.back.week) - already)) : all
  const make = (from: string, to: string, asked: Wish, week: number | undefined, n?: number): Change => {
    const base = at && week != null ? at.plan(week) : { program, share: undefined }
    const days = changeWeek(base.program, asked, history, have, from, roles, experience, n ?? startable(program), gear)
      .map((d) => (at && base.share != null ? { ...d, ease: base.share, began: at.back.began } : at ? { ...d, began: at.back.began } : d))
    const most = person && week != null ? mostWorkouts(week) : usual
    return {
      ...keepChange(days, asked, from, to), wish: asked, counted: weekStartOf(until),
      ...(at && week != null && { back: { ...at.back, week } }),
      ...(most < usual && { week_days: most }),
    }
  }
  const first = make(today, until, wish, at?.back.week, left)
  // The week asks for no more than was agreed to, wherever its workouts are counted.
  const once = first.days.filter((d) => d.once).length
  if (once) first.week_days = already + once
  const changes = [first]
  // The weeks back come by themselves: the plan's own weight the day after the first of them would be
  // the jump they are there to prevent. Those of a change already kept stay as they were agreed to.
  if (at && !kept) {
    const [from, to] = [addDays(until, 1), addDays(until, 7)]
    for (let week = 0; week < at.weeks; week++) {
      // A way of one week is kept as one too, so that its end is asked for (heldBack).
      if (week !== at.back.week || !isEmpty(wish) || at.weeks === 1) changes.push({ ...make(from, to, {}, week), step: true })
    }
    if (at.fresh) changes.push({ ...make(from, to, {}, at.weeks), step: true, stays: true })
  }
  const base = at ? at.plan(at.back.week).program : program
  return {
    program: base, back: at?.back ?? null, days: first.days, left, wish, until, changes,
    now: once || Math.min(first.days.length, Math.max(1, left)),
    more: at ? at.weeks - 1 - at.back.week : 0,
  }
}

const isEmpty = (wish: Wish) => !Object.keys(wish).length

/** Every change once this one is agreed to. What held this week ends, and so does a way back when there
 *  is a new one. `at` is the moment. */
export function agreed(held: readonly Change[], preview: Pick<Preview, 'changes'>, today: string, at: string): Change[] {
  const [first] = preview.changes
  const anew = preview.changes.some((c) => c.step)
  const over = (c: Change) => !c.ended && (c.step ? anew : c.to >= today && c.from <= first.to)
  return [...held.map((c) => (over(c) ? { ...c, ended: today } : c)), ...preview.changes.map((c) => ({ ...c, at }))]
}

/** The plan as it was again, from now on. Nothing is thrown away: what was trained under a change is
 *  read by it. */
export const undone = (held: readonly Change[], today: string): Change[] =>
  held.map((c) => (!c.ended && (c.step || c.to >= today) ? { ...c, ended: today } : c))

/** The day ids of a program trained under a change. On the day it was agreed to, a workout counts only
 *  when it was one of the change: the one from that morning was the plan's. */
export function doneUnder(
  change: Change, trained: readonly { program_day_id?: number | null; day: string; covered_day_ids?: number[] }[], started: readonly StartedDay[] = [],
): Set<number> {
  const first = change.at ? workoutDay({ started_at: change.at }) : change.from
  const of = trained.filter((w) => {
    if (w.program_day_id == null || w.day < change.from) return false
    return w.day > first || !!w.covered_day_ids?.length
      || started.some((s) => s.id === w.program_day_id && s.day === w.day)
  })
  return new Set(of.map((w) => w.program_day_id!))
}

/** A changed day that was started: the day its workout is logged under, and all it stands for. */
export interface StartedDay { id: number; day: string; covers: number[] }

/** The program with the days a changed workout covered marked done. A server that does not know of
 *  covered days logs that workout under one day only, so the rest are added here while the workout is in
 *  the round it shows. `trained` are that round's workouts and the ones waiting to upload. */
export function withCovered<P extends Pick<Program, 'days' | 'done_day_ids' | 'current_day_index'>>(
  program: P, started: readonly StartedDay[], trained: readonly { program_day_id?: number | null; day: string }[],
): P {
  const covered = started
    .filter((s) => trained.some((w) => w.program_day_id === s.id && w.day === s.day))
    .flatMap((s) => s.covers)
  const had = program.done_day_ids ?? []
  if (covered.every((id) => had.includes(id))) return program
  const done = new Set([...had, ...covered])
  const all = program.days ?? []
  const open = (d: (typeof all)[number]) => !d.is_rest_day && d.id != null && !done.has(d.id)
  // Nothing left: the round is over, and the server's own due day starts the next one.
  if (!all.some(open)) return { ...program, done_day_ids: [] }
  const from = program.current_day_index
  const at = [...all.keys()].map((i) => (from + i) % all.length).find((i) => open(all[i]))!
  return { ...program, done_day_ids: [...done], current_day_index: at }
}

/** Nothing of the plan is another for it: no lift, no set, and as many workouts. */
export const asPlanned = (change: Pick<Change, 'back' | 'hold' | 'week_days'>, days: readonly ChangedDay[]): boolean =>
  !change.back && !change.hold && change.week_days == null && days.every((d) => !d.once && !d.why.length)

export interface KeptWeek {
  /** The program as this week reads: changed days where they cover, the one due first. */
  program: Program
  change: Change
  /** The changed workouts still to do. */
  left: ShownDay[]
  done: ShownDay[]
}

/** The change that holds today laid over the program; null when none does. `changes` are `dated`. `done` are the day ids
 *  trained under it. The plan is not written. */
export function keptWeek(
  program: Program, changes: readonly Change[] | null | undefined, done: ReadonlySet<number>, gear: Gear, today: string,
): KeptWeek | null {
  const change = activeChange(changes ?? [], today)
  if (!change) return null
  const shown = thisWeek(program, { v: 1, run: null, change }, [], gear, today).days
  const stands = shown.filter((d): d is AheadDay & ShownDay => 'covers' in d)
  // From the day that is due, a covered day read as the one that stands for it.
  const all = program.days ?? []
  const round = [...all.slice(program.current_day_index), ...all.slice(0, program.current_day_index)]
  const covering = new Map<Key, AheadDay & ShownDay>(stands.flatMap((d) => d.covers.map((key) => [key, d] as const)))
  const left = [...new Set(round.flatMap((d) => covering.get(keyOf(d)) ?? []))].filter((d) => !done.has(d.id!) && d.exercises.length > 0)
  const finished = stands.filter((d) => done.has(d.id!))
  // Days put together are done once. Any other changed day still reads changed when it comes round again.
  const gone = new Set(stands.filter((d) => (d.once ? !left.includes(d) : !d.exercises.length)).map((d) => d.id))
  const days = shown.filter((d) => !gone.has(d.id))
  if (days.every((d) => !('covers' in d))) return { program, change, left, done: finished }
  const next = round
    .map((d) => days.findIndex((x) => x === (covering.get(keyOf(d)) ?? d) && isDayStartable(x)))
    .find((i) => i >= 0)
  return { program: { ...program, days, current_day_index: next ?? 0 }, change, left, done: finished }
}

/** A workout started from a changed day, filled in from last time: nothing above what is there at the
 *  other place, after a break nothing as heavy as before it, and nothing at all from too long ago. A
 *  capped lift is cut loose from the plan's sets, so what is done of it never moves the plan's targets. */
export function changedSession(day: ShownDay, exercises: ActiveSessionExercise[], last: LastTimes, gear: Gear): ActiveSessionExercise[] {
  const old = (id: number) => !!day.began && !!last[id] && workoutDay(last[id]) < day.began
  const known = Object.fromEntries(Object.entries(last).filter(([id]) =>
    !(old(Number(id)) && (day.exercises as ChangedLift[]).some((l) => l.light && l.exercise_id === Number(id)))))
  return fillFromLast(exercises, known).map((filled, i) => {
    const ex = { ...filled, exercise: wholeExercise(filled.exercise) }
    const lift = day.exercises[i] as ChangedLift | undefined
    if (!lift || lift.exercise_id !== ex.exercise_id) return ex
    return {
      ...ex,
      own_numbers: true,
      sets: ex.sets.map((s) => {
        let weight = s.actual_weight
        // Filled from last time: the target gave none. What was done since the break is light already.
        if (!s.target_weight && day.ease != null && old(ex.exercise_id)) weight = lighter(weight, day.ease, ex.exercise?.equipment, gear)
        if (lift.most != null) weight = Math.min(weight, lift.most)
        const next = sameWeight(weight, s.actual_weight) ? s : { ...s, actual_weight: weight }
        return lift.capped ? { ...next, program_set_id: undefined } : next
      }),
    }
  })
}
