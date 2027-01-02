// The weeks ahead and the easier week (plan sections 3.1 and 3.2). The program is never written:
// a week is worked out from it and the history, and lies on top. `today` is handed in.

import type { ProgramSet, WorkoutExercise } from '../types'
import { daysBetween, workoutDay } from '../utils/dateUtils'
import { dayOffer } from '../utils/planDay'
import { isBodyOnly } from '../utils/liftPicture'
import { normaliseSupersets } from '../utils/supersets'
import { trackingTypeOf } from '../utils/trackingType'
import { weekStartOf } from '../utils/weekPlan'
import { AWAY_LIGHTER, AWAY_LONG, comeback, comebackFor, easedDays, longBreakSince, type Comeback } from './comeback'
import { bigStep, keepHeaviest, lighter, sameWeight, stepDown, stepUp } from './step'
import {
  keyOf, liftKey, type Ahead, type AheadDay, type Change, type ChangedDay, type ChangedLift, type Gear, type Key, type LowerOffer, type Program,
  type ProgramDay, type ProgramExercise, type Reason, type ReasonCode, type Run, type Target, type Trained, type Week,
} from './types'

/** A run is over after this many trained weeks. New lifters get the longer one. */
export const runWeeks = (experience: string | undefined): 6 | 8 => (experience === 'new' ? 8 : 6)
export const EASIER_CALLED_OFF_AFTER = 10
const HOLD_STEP = 5
const HOLD_MAX = 60
const BODY_MORE = 5

type Kind = 'weight' | 'reps' | 'hold' | 'none'

interface Planned {
  kind: Kind
  /** The sets the step is about: the heaviest ones; lighter ramp sets stay as written. */
  top: ProgramSet[]
  weight: number
  reps: number
}

/** What a lift asks, and of which sets. */
export function planned(lift: ProgramExercise): Planned {
  const type = trackingTypeOf(lift.exercise)
  const sets = lift.sets ?? []
  const weight = Math.max(0, ...sets.map((s) => s.target_weight || 0))
  // A weight taken away by hand is not filled in again: nothing is asked of such a lift.
  const cleared = !weight && sets.some((s) => s.weight_cleared)
  const top = sets.filter((s) => sameWeight(s.target_weight || 0, weight))
  if (type === 'time' || type === 'time_weight') {
    return { kind: 'hold', top, weight, reps: Math.min(...top.map((s) => s.target_duration || 0)) || 0 }
  }
  const reps = Math.min(...top.map((s) => s.target_reps || 0)) || 0
  const bare = type === 'reps' || (type === 'weight_reps' && isBodyOnly(lift.exercise?.equipment) && !weight)
  return { kind: cleared || type === 'distance_time' || !top.length ? 'none' : bare ? 'reps' : 'weight', top, weight, reps }
}

const lifts = (program: Program): ProgramExercise[] => (program.days ?? []).flatMap((d) => d.exercises ?? [])

/** A new run over the program as it stands. */
export function startRun(program: Program, today: string, opts: { weeks: 6 | 8; easier?: boolean }): Run {
  const targets: Record<Key, Target> = {}
  for (const lift of lifts(program)) {
    const { kind, weight, reps } = planned(lift)
    if (kind !== 'none' && reps > 0) targets[liftKey(lift)] = { weight, reps }
  }
  return { began: today, weeks: opts.weeks, easier: opts.easier ?? true, targets }
}

/** True when the program's new target only writes down what was last done, as taking an offer, the
 *  first weight of a set and lowering a target to what was managed do. */
function writesDown(h: History, lift: ProgramExercise, was: Target, now: Planned): boolean {
  const lighterNow = now.weight < was.weight && !sameWeight(now.weight, was.weight)
  const lowered = lighterNow || now.reps < was.reps
  const last = [...h.mine].reverse().find((w) => w.exercises.some((e) => e.exercise_id === lift.exercise_id))
  const sets = (last?.exercises ?? []).filter((e) => e.exercise_id === lift.exercise_id)
    .flatMap((e) => e.sets ?? []).filter((s) => !s.is_warmup)
  return sets.some((s) => (now.kind === 'reps' || sameWeight(s.weight || 0, now.weight))
      && ((now.kind === 'hold' ? s.duration : s.reps) ?? 0) >= now.reps)
    && sets.every((s) => (s.weight || 0) <= now.weight || sameWeight(s.weight || 0, now.weight))
    // Lowered below something that was done: that is the person's own word, not a writing down.
    && !(lowered && sets.some((s) => ((now.kind === 'hold' ? s.duration : s.reps) ?? 0) > now.reps))
}

function noted(program: Program, run: Run, h: History, today: string): Run {
  let targets = run.targets
  for (const lift of lifts(program)) {
    const now = planned(lift)
    if (now.kind === 'none' || !(now.reps > 0)) continue
    const key = liftKey(lift)
    const was = run.targets[key]
    if (was && was.reps === now.reps && sameWeight(was.weight, now.weight)) continue
    const from = !was ? undefined : writesDown(h, lift, was, now) ? was.from : today
    targets = { ...targets, [key]: { weight: now.weight, reps: now.reps, ...(from && { from }) } }
  }
  return targets === run.targets ? run : { ...run, targets }
}

/** The run with every target the person changed since it last looked. Save it whenever it is not the
 *  run handed in; until then a changed target is asked exactly as it stands. */
export const noteTargets = (program: Program, run: Run, history: readonly Trained[], today: string): Run =>
  noted(program, run, readHistory(program, history, today), today)

/** One time a lift was done. */
interface Done {
  day: string
  /** The heaviest weight that enough sets reached; null with fewer working sets than were asked. A
   *  heavy single or the top of sets worked up never counts. */
  weight: number | null
  /** As many sets as were asked that day, at the planned repetitions. */
  met: boolean
  /** As many sets as the plan has, at the planned repetitions: only this moves a lift on. */
  full: boolean
  /** How many sets were asked that day: fewer than the plan's in a short or an eased workout. */
  asked: number
  /** The repetitions (seconds) of the sets at that weight, best first, as many as asked. */
  values: number[]
  /** The working sets' weights, in the order they were done. */
  loads: number[]
  low: number
  /** Done at a weight that was all there was at another place: it says nothing about the plan's. */
  silent: boolean
}

export interface LiftState {
  /** What is asked next; weight 0 means none is known. */
  weight: number
  reps: number
  /** The weight really lifted last: what an easier week and a week back build on. */
  lifted: number
  misses: number
  /** What moved the ask last, and what it was before. */
  how?: ReasonCode
  was?: { weight: number; reps: number }
  /** The best the last missed workout managed on every set. */
  managed?: number
  /** The weight already came down for the break, so a week back takes nothing more off. */
  eased?: boolean
}

interface Rule {
  kind: Kind
  r: number
  sets: number
  equipment: string | undefined
  gear: Gear
}

/** What comes after `asked` was done in full with `did` repetitions (seconds) on the worst set. */
export function advance(rule: Rule, weight: number, did: number): { weight: number; reps: number } {
  const { kind, r, equipment, gear } = rule
  if (kind === 'hold') return { weight, reps: did >= HOLD_MAX ? did : Math.min(HOLD_MAX, did + HOLD_STEP) }
  if (kind === 'reps') return { weight, reps: Math.min(r + BODY_MORE, did + 1) }
  const room = weight > 0 && bigStep(weight, equipment, gear) ? BODY_MORE : 2
  if (weight > 0 && did >= r + room) return { weight: stepUp(weight, equipment, gear), reps: r }
  return { weight, reps: Math.min(r + room, did + 1) }
}

const under = (w: number, than: number) => w < than && !sameWeight(w, than)

/** A workout under the asked weight that still is no step down: half the sets or more were at it, or
 *  the sets were worked up to it. */
function holds({ loads, asked }: Done, weight: number): boolean {
  const atIt = (reached(loads, halfOf(asked)) ?? 0)
  const workedUp = loads.every((w, i) => i === 0 || w >= loads[i - 1]) && !under(loads[loads.length - 1], weight)
  return !under(atIt, weight) || workedUp
}

function fold(rule: Rule, state: LiftState, done: Done, counts: boolean): LiftState {
  const held = done.weight != null && under(done.weight, state.weight) && holds(done, state.weight)
  const w = held ? state.weight : done.weight
  const above = w != null && w > state.weight && !sameWeight(w, state.weight)
  const below = w != null && under(w, state.weight)
  // There is always a way down: a lighter workout is followed. Up only for the planned repetitions.
  const asked = below || (above && (done.full || !state.weight)) ? { weight: w!, reps: rule.r } : state
  const worst = Math.min(...done.values)
  const was = { weight: state.weight, reps: state.reps }
  const managed = !held && done.met && worst >= asked.reps
  if (managed && done.full) {
    const next = advance(rule, asked.weight, worst)
    const how: ReasonCode = next.weight > asked.weight ? 'weight_up'
      : next.reps <= worst ? 'same_again' : rule.kind === 'hold' ? 'more_seconds' : 'more_reps'
    return { ...next, lifted: asked.weight, misses: 0, how, was }
  }
  // Not all done, or fewer sets than the plan has: the same again. Only the first is a miss.
  return {
    weight: asked.weight,
    reps: asked.reps,
    lifted: w == null ? state.lifted : Math.min(w, asked.weight) || state.lifted,
    misses: managed ? 0 : counts ? state.misses + 1 : 0,
    ...(!managed && Number.isFinite(worst) && { managed: worst }),
    how: below ? 'followed_down' : 'same_again',
    was,
  }
}

interface Logged {
  day: string
  dayKey: Key | null
  exercises: WorkoutExercise[]
}

interface History {
  /** Days of every workout up to today, oldest first: what a break is measured by. */
  days: string[]
  /** This program's workouts up to today, oldest first. */
  mine: Logged[]
}

export function readHistory(program: Program, history: readonly Trained[], today: string): History {
  const past = history
    .map((w) => ({ w, day: workoutDay(w) }))
    .filter((x) => x.day <= today)
    .sort((a, b) => a.day.localeCompare(b.day) || a.w.started_at.localeCompare(b.w.started_at))
  const keys = new Map((program.days ?? []).map((d) => [d.id, keyOf(d)]))
  return {
    days: past.map((x) => x.day),
    mine: past.filter((x) => x.w.program_id === program.id)
      .map((x) => ({ day: x.day, dayKey: keys.get(x.w.program_day_id ?? undefined) ?? null, exercises: x.w.exercises ?? [] })),
  }
}

/** The week of the run `day` falls in: trained Monday weeks before it, plus one. */
function weekNumber(run: Run, h: History, day: string): number {
  const monday = weekStartOf(day)
  return new Set(h.mine.filter((w) => w.day >= run.began).map((w) => weekStartOf(w.day)).filter((m) => m < monday)).size + 1
}

/** The `n`th heaviest: the most that `n` sets reached. */
const reached = (weights: number[], n: number): number | null => [...weights].sort((a, b) => b - a)[n - 1] ?? null

/** True when the plan holds this exercise more than once with different targets: a heavy and a
 *  light day. Then one day's history says nothing about the other. */
function differs(days: ProgramDay[], lift: ProgramExercise): boolean {
  const targets = days.flatMap((d) => d.exercises ?? []).filter((l) => l.exercise_id === lift.exercise_id)
    .map((l) => planned(l)).map((p) => `${p.reps}:${Math.round(p.weight * 10)}`)
  return new Set(targets).size > 1
}

/** The sets of one lift in a workout. A day may hold the exercise twice: then by block, or, saved as
 *  one block, by position. */
function setsOfLift(exercises: WorkoutExercise[], lift: ProgramExercise, day: ProgramDay) {
  const blocks = exercises.filter((e) => e.exercise_id === lift.exercise_id)
  const places = (day.exercises ?? []).filter((l) => l.exercise_id === lift.exercise_id)
  const at = places.indexOf(lift)
  if (places.length > 1 && at >= 0 && blocks.length === places.length) return blocks[at].sets ?? []
  const all = blocks.flatMap((e) => e.sets ?? []).filter((s) => !s.is_warmup)
  if (places.length < 2 || at < 0) return all
  const from = places.slice(0, at).reduce((sum, l) => sum + (l.sets ?? []).length, 0)
  return all.slice(from, at === places.length - 1 ? undefined : from + (lift.sets ?? []).length)
}

/** The lift of a changed day a logged exercise was done as, when the workout was done under a change:
 *  a merged day holds lifts of other days. */
function doneAs(changes: readonly Change[], w: Logged, exerciseId: number): ChangedLift | undefined {
  for (const change of changes) {
    if (w.day < change.from || w.day > change.to) continue
    const lift = change.days.find((d) => keyOf(d) === w.dayKey)?.exercises.find((l) => l.exercise_id === exerciseId)
    if (lift) return lift
  }
  return undefined
}

function timesDone(ctx: Context, lift: ProgramExercise, day: ProgramDay, { kind, r, sets: top }: Rule): Done[] {
  const key = liftKey(lift)
  const has = ctx.h.mine.filter((w) => w.exercises.some((e) => e.exercise_id === lift.exercise_id))
    .map((w) => ({ w, as: doneAs(ctx.changes, w, lift.exercise_id) }))
    .filter(({ as }) => !as || liftKey(as) === key)
  // The same lift on two days of a plan has two histories, when workouts say which day they were.
  const ofDay = has.filter(({ w, as }) => as || w.dayKey === keyOf(day))
  const out: Done[] = []
  for (const { w, as } of ofDay.length || differs(ctx.days, lift) ? ofDay : has) {
    const rows = as ? w.exercises.filter((e) => e.exercise_id === lift.exercise_id).flatMap((e) => e.sets ?? [])
      : setsOfLift(w.exercises, lift, day)
    const sets = rows
      .filter((s) => !s.is_warmup && ((kind === 'hold' ? s.duration : s.reps) ?? 0) > 0)
      .map((s) => ({ weight: kind === 'reps' ? 0 : s.weight || 0, value: kind === 'hold' ? s.duration! : s.reps }))
    if (!sets.length) continue
    const previous = out[out.length - 1]
    const halved = ctx.halved.has(w.day) || ctx.easierDays.has(w.day)
      || (!!previous && daysBetween(previous.day, w.day) >= AWAY_LONG)
    const asked = Math.min(top, as ? as.sets.length : halved ? halfOf(top) : top)
    const planned = sets.filter((s) => s.value >= r)
    const loads = (list: typeof sets) => list.map((s) => s.weight)
    const met = reached(loads(planned), asked)
    // Where more sets were done than were asked, the weight is what that many reached: with one set
    // asked after a break, a heavy single among others still is not every set.
    const counted = Math.max(asked, Math.min(top, sets.length))
    const weight = met == null ? reached(loads(sets), asked) : reached(loads(planned), counted) ?? reached(loads(sets), counted)
    const at = (met == null ? sets : planned).filter((s) => weight == null || s.weight >= weight || sameWeight(s.weight, weight))
    out.push({
      day: w.day,
      weight,
      met: met != null,
      full: reached(loads(planned), top) != null,
      asked,
      values: at.map((s) => s.value).sort((a, b) => b - a).slice(0, asked),
      loads: loads(sets),
      low: Math.min(...loads(sets)),
      silent: !!as?.capped,
    })
  }
  return out
}

interface Context {
  days: ProgramDay[]
  run: Run
  gear: Gear
  h: History
  changes: Change[]
  /** Workout days in the weeks after a break, with the share of the weight asked then. */
  eased: Map<string, number>
  /** Workout days when half the sets were asked after a break. */
  halved: Set<string>
  today: string
  /** Days of the run's easier week: they say nothing about the next step. */
  easierDays: Set<string>
}

function contextOf(days: ProgramDay[], ahead: Ahead, run: Run, gear: Gear, h: History, today: string): Context {
  // `h.mine` is oldest first, so the Mondays come out in the run's own order.
  const mondays = [...new Set(h.mine.filter((w) => w.day >= run.began).map((w) => weekStartOf(w.day)))]
  const easier = run.easier ? mondays[run.weeks - 1] : undefined
  const easierDays = new Set(h.mine.filter((w) => w.day >= run.began && weekStartOf(w.day) === easier).map((w) => w.day))
  const short = easedDays(h.days)
  const eased = new Map<string, number>()
  const halved = new Set<string>()
  h.days.forEach((day, i) => {
    const back = comeback(h.days.slice(0, i + 1), day)
    if (back?.halfSets) halved.add(day)
    if (short.has(day)) eased.set(day, back?.weight ?? 1)
  })
  const changes = [...(ahead.change ? [ahead.change] : []), ...(ahead.past ?? [])]
  return { days, run, gear, h, today, changes, eased, halved, easierDays }
}

interface Read {
  plan: Planned
  rule: Rule
  state: LiftState
  /** The share of the weight this lift comes back at, when it was long not done: 1 otherwise. */
  ease: number
  /** Days since it was last done. */
  away: number
  /** The day it was last done. */
  last?: string
}

/** Each lift comes back lighter the first time after its own break, on whatever day that is. */
const easeFor = (away: number): number => (away >= AWAY_LONG ? 0.8 : away >= AWAY_LIGHTER ? 0.9 : 1)

/** An eased workout that was not done as asked: the lift starts again no heavier than it managed. */
function missedEased(rule: Rule, state: LiftState, done: Done, share: number): LiftState {
  const asked = share < 1 ? lighter(state.lifted, share, rule.equipment, rule.gear) : state.lifted
  const lifted = done.weight ?? done.low
  if (done.met && Math.min(...done.values) >= rule.r && !under(lifted, asked)) return state
  const weight = Math.min(state.weight, lifted)
  return { weight, reps: rule.r, lifted: weight, misses: 0, how: 'eased_missed', was: { weight: state.weight, reps: state.reps }, eased: true }
}

function readLift(ctx: Context, lift: ProgramExercise, day: ProgramDay): Read | null {
  const plan = planned(lift)
  const target = ctx.run.targets[liftKey(lift)]
  const r = target?.reps ?? plan.reps
  if (plan.kind === 'none' || !(r > 0)) return null
  const rule: Rule = { kind: plan.kind, r, sets: plan.top.length, equipment: lift.exercise?.equipment, gear: ctx.gear }
  const all = timesDone(ctx, lift, day, rule)
  const told = all.filter((d) => !d.silent)
  const by = target?.from
  // Before the run only the last time counts, however good an older one was. After the person changed
  // the target, only what was done since, and on that day only what stays within it.
  const last = by ? undefined : told.filter((d) => d.day < ctx.run.began).pop()
  const since = told.filter((d) => (by
    ? d.day > by || (d.day === by && d.values[0] <= r && d.loads.every((w) => !under(plan.weight, w)))
    : d.day >= ctx.run.began))
  // A last time that was not the planned sets and repetitions never raises the plan's target.
  let start = plan.weight
  if (last) {
    const held = last.weight ?? last.low
    start = last.full || !(plan.weight > 0) ? held : holds(last, plan.weight) ? plan.weight : Math.min(held, plan.weight)
  } else if (since.length && !by) {
    start = plan.weight > 0 ? plan.weight : since[0].weight ?? since[0].low
  }
  let state: LiftState = { weight: start, reps: r, lifted: start, misses: 0, ...(by && { how: 'by_hand' as const }) }
  // More repetitions than the target before the run began: the target was lowered, and it stands.
  if (last?.full && last.values[0] <= r) state = fold(rule, state, last, false)
  for (const done of since) {
    const previous = all[all.indexOf(done) - 1]
    const eased = ctx.eased.get(done.day)
    if (eased != null || ctx.easierDays.has(done.day)) {
      state = missedEased(rule, state, done, eased ?? 1)
      continue
    }
    if (previous && daysBetween(previous.day, done.day) >= AWAY_LONG) {
      // Heavier than before the break only when every set of the plan was done.
      const weight = done.full ? done.weight! : Math.min(state.weight, done.weight ?? done.low)
      state = { weight, reps: r, lifted: weight, misses: 0 }
    }
    state = fold(rule, state, done, true)
  }
  // A lower target wins. The program holds the weights really lifted (section 4), so lifting more
  // than it says, with no offer waiting to be taken, means it was lowered or the offer refused.
  const offered = Math.max(0, ...plan.top.map((s) => s.suggested_weight ?? 0))
  const most = Math.max(plan.weight, offered)
  if (plan.weight > 0 && state.weight > most && !sameWeight(state.weight, most) && state.lifted > most && !sameWeight(state.lifted, most)) {
    state = { weight: plan.weight, reps: r, lifted: plan.weight, misses: 0, how: 'by_hand', was: { weight: state.weight, reps: state.reps } }
  }
  // No weight yet on a weighted lift: nothing is forecast until the first workout.
  if (plan.kind === 'weight' && !(state.weight > 0)) return null
  const latest = all[all.length - 1]
  const away = latest ? daysBetween(latest.day, ctx.today) : 0
  return { plan, rule, state, ease: easeFor(away), away, last: latest?.day }
}

interface Ask { weight: number; reps: number; sets?: number; share?: number }

function writeLift(lift: ProgramExercise, { plan, rule }: Read, ask: Ask): ProgramExercise {
  const isTop = new Set(plan.top)
  const hold = plan.kind === 'hold'
  const all = lift.sets ?? []
  const kept = ask.sets == null ? all : keepHeaviest(all, ask.sets)
  let changed = kept !== all
  const sets = kept.map((s) => {
    if (!isTop.has(s)) {
      // A ramp set comes down with its lift and never stands above the top set.
      if (plan.kind === 'reps' || !(ask.weight > 0)) return s
      const eased = ask.share != null && ask.share < 1 ? lighter(s.target_weight, ask.share, rule.equipment, rule.gear) : s.target_weight
      const weight = Math.min(eased, ask.weight)
      if (weight === s.target_weight) return s
      changed = true
      return { ...s, target_weight: weight }
    }
    const weight = plan.kind === 'reps' || sameWeight(ask.weight, s.target_weight) ? s.target_weight : ask.weight
    const reps = hold ? s.target_reps : ask.reps
    const duration = hold ? ask.reps : s.target_duration
    if (weight === s.target_weight && reps === s.target_reps && duration === s.target_duration) return s
    changed = true
    return { ...s, target_weight: weight, target_reps: reps, ...(hold && { target_duration: duration }) }
  })
  return changed ? { ...lift, sets } : lift
}

export const halfOf = (sets: number): number => Math.ceil(sets / 2)

/** The weight and reps a week asks of a lift, by what kind of week it is. */
function askFor(read: Read, kind: 'normal' | 'easier' | 'back', back: Comeback | null, total: number): Ask {
  const { state, rule, ease } = read
  const built = state.lifted || state.weight
  // Off once, not twice: a lift that already came down for this break stays where it is.
  const restarted = !!back?.since && back.away >= AWAY_LONG && !!read.last && read.last >= back.since
  const share = Math.min(ease, state.eased || restarted ? 1 : back?.weight ?? 1)
  const weight = share < 1 ? lighter(built, share, rule.equipment, rule.gear) : built
  const half = { sets: halfOf(total) }
  if (kind === 'easier') return { weight, share, reps: rule.r, ...half }
  const fewer = (back?.halfSets || ease <= easeFor(AWAY_LONG)) && half
  if (kind === 'back') return { weight, share, reps: rule.r, ...fewer }
  if (ease < 1) return { weight, share, reps: rule.r, ...fewer }
  return { weight: state.weight, reps: state.reps }
}

/** A lift nothing can be said about still gets fewer sets when the week asks that. */
function fewerSets(lift: ProgramExercise, kind: Week['kind'], back: Comeback | null): ProgramExercise {
  const all = lift.sets ?? []
  if (kind !== 'easier' && !(kind === 'back' && back?.halfSets)) return lift
  const kept = keepHeaviest(all, halfOf(all.length))
  return kept === all ? lift : { ...lift, sets: kept }
}

function reasonFor(lift: ProgramExercise, read: Read, ask: Ask, now: ProgramExercise, kind: Week['kind'], back: Comeback | null): Reason | null {
  const { state, rule } = read
  const sets = (lift.sets ?? []).length
  const about = { lift: liftKey(lift), exercise_id: lift.exercise_id, to: { weight: ask.weight, reps: ask.reps, sets: now.sets.length } }
  const from = { weight: state.lifted || state.weight, reps: rule.r, sets }
  if (kind === 'easier') return { ...about, code: 'easier', from }
  if (kind === 'back' && back) return { ...about, code: 'back', from, days: back.away, week: back.week }
  if (read.ease < 1) return { ...about, code: 'not_done_lately', from, days: read.away }
  return state.how ? { ...about, code: state.how, ...(state.was && { from: { ...state.was, sets } }) } : null
}

/** Writes every lift of the plan, and says why on its day. The same days when nothing is to be said. */
function mapLifts(days: ProgramDay[], write: (lift: ProgramExercise, day: ProgramDay) => [ProgramExercise, (Reason | null)?]): AheadDay[] {
  const out = days.map((day): AheadDay => {
    const lifts = day.exercises ?? []
    const next = lifts.map((l) => write(l, day))
    const why = next.flatMap(([, reason]) => (reason ? [reason] : []))
    if (!why.length && next.every(([l], i) => l === lifts[i])) return day
    return { ...day, exercises: next.map(([l]) => l), ...(why.length && { why }) }
  })
  return out.some((d, i) => d !== days[i]) ? out : days
}

/** A kept change under what the week asks now: a break, an easier week or a target lowered by hand
 *  takes from it, and nothing ever adds to it. Repetitions come down with a lower weight, and on
 *  their own only when `strict`: the week or the person asks it, not the next step of the run. */
function guarded(shown: ChangedLift, asked: ProgramExercise, strict: boolean): ChangedLift {
  const sets = shown.sets.length > asked.sets.length ? keepHeaviest(shown.sets, asked.sets.length) : shown.sets
  const heaviest = asked.sets.reduce((a, b) => (b.target_weight > a.target_weight ? b : a), asked.sets[0])
  let changed = sets !== shown.sets
  const next = sets.map((s) => {
    const now = (s.id != null || 'uid' in s ? asked.sets.find((a) => keyOf(a) === keyOf(s)) : undefined) ?? heaviest
    const weight = now.weight_cleared && !(now.target_weight > 0) ? 0
      : now.target_weight > 0 ? Math.min(s.target_weight, now.target_weight) : s.target_weight
    // A heavier ask starts again at fewer repetitions, which says nothing about the weight kept here.
    const comesDown = now.target_weight < s.target_weight || (strict && now.target_weight <= s.target_weight)
    const reps = comesDown ? Math.min(s.target_reps, now.target_reps) : s.target_reps
    const duration = comesDown && s.target_duration ? Math.min(s.target_duration, now.target_duration ?? s.target_duration) : s.target_duration
    if (weight === s.target_weight && reps === s.target_reps && duration === s.target_duration) return s
    changed = true
    return { ...s, target_weight: weight, target_reps: reps, ...(duration !== undefined && { target_duration: duration }) }
  })
  return changed ? { ...shown, sets: next } : shown
}

/** The changed days stand for the ones they cover, as they were agreed to but for what `guarded` and
 *  the week take away. A lift the person has since removed from the program goes too. */
function withChange(
  program: Program, days: AheadDay[], ahead: Ahead, today: string, kind: Week['kind'] = 'plan', back: Comeback | null = null,
  run: Run | null = null,
): AheadDay[] {
  const change = ahead.change
  if (!change || today < change.from || today > change.to) return days
  const asked = new Map(days.flatMap((d) => d.exercises ?? []).map((l) => [liftKey(l), l]))
  const inPlan = new Set(lifts(program).map(liftKey))
  const reasons = new Map(days.flatMap((d) => d.why ?? []).map((r) => [r.lift, r]))
  // A changed day stands at the last of its days that is still one to train: the day it was saved as
  // may have been removed since, or rest now.
  const training = new Set((program.days ?? []).filter((d) => !d.is_rest_day).map(keyOf))
  const standing = new Map<Key, { stands: ChangedDay; covers: Key[] }>()
  const covered = new Set<Key>()
  for (const stands of change.days) {
    const covers = stands.covers.filter((key) => training.has(key))
    covers.forEach((key) => covered.add(key))
    if (covers.length) standing.set(covers[covers.length - 1], { stands, covers })
  }
  // What the change knew of. Any other lift was put into the plan since, and is wanted.
  const known = new Set(change.days.flatMap((d) => [
    ...d.exercises.flatMap((l) => [liftKey(l), ...(l.standsFor ? [l.standsFor] : [])]), ...d.why.map((r) => r.lift),
  ]))
  return days.flatMap((day): AheadDay[] => {
    if (!covered.has(keyOf(day))) return [day]
    const at = standing.get(keyOf(day))
    if (!at) return []
    const { stands, covers } = at
    const why: Reason[] = [...stands.why]
    const kept = stands.exercises.flatMap((l) => {
      const key = liftKey(l)
      const now = asked.get(key)
      // A stand-in from the other place has no past to go by; it goes when the lift it is for does.
      if (l.standsFor) return inPlan.has(l.standsFor) ? [fewerSets(l, kind, back) as ChangedLift] : []
      if (!now || !inPlan.has(key)) return []
      // Without a run the program is what is asked. With one, a target changed during the change counts.
      const edited = run?.targets[key]?.from
      const next = guarded(l, now, !run || kind === 'back' || kind === 'easier' || (!!edited && edited >= change.from))
      const reason = next !== l ? reasons.get(key) : undefined
      if (reason) why.push(reason)
      return [next]
    })
    const added = days.filter((d) => covers.includes(keyOf(d))).flatMap((d) => d.exercises ?? []).filter((l) => !known.has(liftKey(l)))
    const exercises = added.length || kept.length < stands.exercises.length ? normaliseSupersets([...kept, ...added]) : kept
    return [{ ...stands, id: day.id, name: day.name, order_index: day.order_index, covers, exercises, why, startable: exercises.length > 0 } as AheadDay]
  })
}

/** The day that is due among those shown: a changed day stands under another id than the one due. */
function dueDay(program: Program, days: AheadDay[], ahead: Ahead | null, today: string): number | null {
  const due = program.days?.[program.current_day_index]
  if (!due || due.is_rest_day) return null
  const change = ahead?.change
  const stands = change && today >= change.from && today <= change.to
    ? days.find((d) => 'covers' in d && (d as unknown as ChangedDay).covers.includes(keyOf(due))) : undefined
  return (stands ?? days.find((d) => keyOf(d) === keyOf(due)))?.id ?? null
}

function plain(program: Program, ahead: Ahead | null, today: string, n: number, of: number, kind: 'plan' | 'over'): Week {
  const days = ahead ? withChange(program, program.days, ahead, today) : program.days
  return { n, of, kind, days, due: dueDay(program, days, ahead, today), forecast: false, lower: [] }
}

/** A lower target after three misses; null when there is nothing below. */
function lowerFor(lift: ProgramExercise, { plan, rule, state }: Read): LowerOffer | null {
  const about = { key: liftKey(lift), exercise_id: lift.exercise_id }
  if (plan.kind === 'weight') {
    const weight = stepDown(state.weight, rule.equipment, rule.gear)
    return weight == null ? null : { ...about, weight, reps: rule.r }
  }
  // Without a weight to take off, the way down is what was managed.
  const best = state.managed ?? 0
  const reps = plan.kind === 'hold' ? Math.max(HOLD_STEP, Math.floor(best / HOLD_STEP) * HOLD_STEP) : Math.max(1, best)
  return reps < state.reps ? { ...about, weight: state.weight, reps } : null
}

export function thisWeek(program: Program, ahead: Ahead | null, history: readonly Trained[], gear: Gear, today: string): Week {
  if (!ahead?.run) return plain(program, ahead, today, 0, 0, 'plan')
  const h = readHistory(program, history, today)
  const run = noted(program, ahead.run, h, today)
  const n = weekNumber(run, h, today)
  if (n > run.weeks) return plain(program, ahead, today, run.weeks, run.weeks, 'over')
  const back = comeback(h.days, today)
  const off = run.easier && n === run.weeks && calledOff(h, today)
  const kind = back ? 'back' : run.easier && n === run.weeks && !off ? 'easier' : 'normal'
  const ctx = contextOf(program.days, ahead, run, gear, h, today)
  const lower: LowerOffer[] = []
  const written = mapLifts(program.days, (lift, day) => {
    const read = readLift(ctx, lift, day)
    if (!read) return [fewerSets(lift, kind, back)]
    if (kind === 'normal' && read.state.misses >= 3) {
      const offer = lowerFor(lift, read)
      if (offer) lower.push(offer)
    }
    const ask = askFor(read, kind, back, (lift.sets ?? []).length)
    const now = writeLift(lift, read, ask)
    return [now, reasonFor(lift, read, ask, now, kind, back)]
  })
  const days = withChange(program, written, ahead, today, kind, back, run)
  return {
    n, of: run.weeks, kind, days, due: dueDay(program, days, ahead, today), forecast: false, lower,
    ...(back && { away: back.away }),
    ...(off && { calledOff: true }),
    ...(longBreakSince(h.days, run.began, today) && { newRun: true }),
  }
}

/** What a break takes away from: the weight each lift was last done at in the plan's own way, and the
 *  days since. What was done under a change counts as that change asked it. */
export function lastDone(
  program: Program, past: readonly Change[], history: readonly Trained[], gear: Gear, today: string,
): Map<Key, { weight: number; away: number }> {
  const run = startRun(program, today, { weeks: 8, easier: false })
  const h = readHistory(program, history, today)
  const ctx = contextOf(program.days ?? [], { v: 1, run, change: null, past: [...past] }, run, gear, h, today)
  const out = new Map<Key, { weight: number; away: number }>()
  for (const day of program.days ?? []) {
    for (const lift of day.exercises ?? []) {
      const read = readLift(ctx, lift, day)
      if (read) out.set(liftKey(lift), { weight: read.state.lifted || read.state.weight, away: read.away })
    }
  }
  return out
}

/** Away ten days or more just before this week's first workout. */
function calledOff(h: History, today: string): boolean {
  const monday = weekStartOf(today)
  const last = [...h.days].reverse().find((d) => d < monday)
  const first = h.days.find((d) => d >= monday) ?? today
  return !!last && daysBetween(last, first) >= EASIER_CALLED_OFF_AFTER
}

/** This week and the ones after it, each as if the one before went as planned. */
export function forecast(program: Program, ahead: Ahead, history: readonly Trained[], gear: Gear, today: string): Week[] {
  if (!ahead.run) return []
  const now = thisWeek(program, ahead, history, gear, today)
  if (now.kind === 'over') return []
  // After ten weeks away only the week at hand can be said: the rest belongs to a new run.
  if (now.newRun) return [now]
  const h = readHistory(program, history, today)
  const run = noted(program, ahead.run, h, today)
  const ctx = contextOf(program.days, ahead, run, gear, h, today)
  // After four weeks or more away the second week is still a little lighter.
  const current = comeback(h.days, today)
  const second = current && current.weight !== comebackFor(current.away, 2)?.weight ? comebackFor(current.away, 2) : null
  const reads = new Map<ProgramExercise, Read | null>()
  for (const day of program.days ?? []) for (const l of day.exercises ?? []) reads.set(l, readLift(ctx, l, day))
  const out = [now]
  for (let n = now.n + 1; n <= run.weeks; n++) {
    const back = out.length === 1 ? second : null
    const kind = back ? 'back' : run.easier && n === run.weeks ? 'easier' : 'normal'
    // The week before went as planned, unless it was eased.
    if (out[out.length - 1].kind === 'normal') {
      for (const [lift, read] of reads) {
        if (!read) continue
        const was = { weight: read.state.weight, reps: read.state.reps }
        // A lift that came back lighter goes on from there.
        if (read.ease < 1) {
          const { weight } = askFor(read, 'normal', null, 0)
          reads.set(lift, { ...read, ease: 1, state: { weight, reps: read.rule.r, lifted: weight, misses: 0, how: 'same_again', was } })
          continue
        }
        const next = advance(read.rule, read.state.weight, read.state.reps)
        const how: ReasonCode = next.weight > was.weight ? 'weight_up'
          : next.reps <= was.reps ? 'same_again' : read.rule.kind === 'hold' ? 'more_seconds' : 'more_reps'
        reads.set(lift, { ...read, state: { ...next, lifted: read.state.weight, misses: 0, how, was } })
      }
    }
    const days = mapLifts(program.days, (lift) => {
      const read = reads.get(lift)
      if (!read) return [fewerSets(lift, kind, back)]
      const ask = askFor(read, kind, back, (lift.sets ?? []).length)
      const written = writeLift(lift, read, ask)
      return [written, reasonFor(lift, read, ask, written, kind, back)]
    })
    out.push({ n, of: run.weeks, kind, days, due: null, forecast: true, lower: [], ...(back && { away: back.away }) })
  }
  return out
}

/** The waiting targets of the free "Ready for more" that a run can stand behind: sets done with at
 *  least the run's repetitions, so one heavy single never becomes the target. For a screen to show;
 *  the person takes them or not, and the app never does it for them. */
export function offersToRead(day: ProgramDay, run: Run | null): number[] {
  if (!run) return []
  const offer = dayOffer(day)
  if (!offer) return []
  const waiting = new Set(offer.setIds)
  return (day.exercises ?? []).flatMap((lift) => {
    const r = run.targets[liftKey(lift)]?.reps ?? planned(lift).reps
    return (lift.sets ?? [])
      .filter((s) => s.id != null && waiting.has(s.id) && s.suggested_reps! >= r)
      .map((s) => s.id!)
  })
}
