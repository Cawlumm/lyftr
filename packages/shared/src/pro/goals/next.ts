// Where a person stands on a goal and what today's session is. State, finished workouts and
// today's day go in. Step, passes and misses are worked out again every time, so a deleted or
// edited workout is seen. No words here: a screen says the codes through `t()`.

import type { Exercise, WorkoutExercise } from '../../types'
import { addDays, daysBetween, workoutDay } from '../../utils/dateUtils'
import type { Trained } from '../types'
import {
  ASSUMED_HANG, HANG_BY, HANG_TRY, HELPED, KNEES, LIMITS, LOWERINGS, PASSES_NEEDED, PLANS, PUSHUPS, SINGLES, TIMED, TOP_UP,
  type Goal, type Move, type Need, type Step, type Work,
} from './plans'
import { standsAt } from './moves'

export interface GoalState {
  goal: Goal
  began: string
  start: number
  /** Every step the person accepted, and every new start test. `at` is an instant, `day` the
   *  calendar day it was where the person stood (YYYY-MM-DD), stored like a workout's. */
  moves: {
    at: string
    day: string
    to: number
    /** The step came from a new start test. */
    test?: true
    /** What the phone knew when it recorded it (`moves.ts`); absent from an earlier build. */
    n?: number
    from?: number
    after?: string
  }[]
  /** "Do you have a safe place to row?" Asked of the person, never guessed from the log. */
  row?: boolean
  /** Test build: which workouts were goal sessions, matched by their exact start. */
  sessions?: {
    started_at: string
    step: number
    confirmed?: Confirmed[]
    practice?: true
    /** What each move asked, by the move that was to be done: what is read a miss from. */
    asked?: Partial<Record<Move, number[]>>
  }[]
  days?: 2 | 3
  /** Every try at a later plate (`jumpsFor`), passed or not: one a day, and a failed plate waits. */
  tries?: { at: string; day: string; to: number; ok: boolean }[]
}

/** One set the person answered for on a goal screen: the only kind that can pass a test, since the
 *  ordinary workout screen saves a set ticked empty with its target. One entry passes one saved set,
 *  matched by these numbers: `seconds` for a hang or hold, `reps` for a counted move, both for a
 *  lowering (seconds each). */
export interface Confirmed {
  move: Move
  reps?: number
  seconds?: number
}

/** The hands height knees stand in for. */
const HEIGHTS_BY_KNEE: readonly Move[] = PUSHUPS.slice(1, 4).map((s) => s.work[0].move)

/** Whether a set would count toward a test of this step (`next.test`): ask whether it was clean. */
export function isDeciding(test: readonly Need[][], move: Move, set: { reps?: number; seconds?: number }): boolean {
  const value = (TIMED.includes(move) ? set.seconds : set.reps) ?? 0
  return test.flat().some((need) => (need.move === move || (move === 'knee_pushup' && HEIGHTS_BY_KNEE.includes(need.move)))
    && value >= need.value && (set.seconds ?? 0) >= (need.seconds ?? 0))
}

/** A finished workout. Of two copies with one start, the one changed last counts: give the edited
 *  or still queued copy its `changed_at` (an instant). */
export type GoalWorkout = Trained & { changed_at?: string }

export interface Input {
  state: GoalState
  /** Every finished workout, the waiting uploads included, in any order. */
  workouts: readonly GoalWorkout[]
  today: string
  moveOf: (e: WorkoutExercise) => Move | undefined
  /** This instant (ISO). Rest between sessions is then held in hours too, whatever the calendar
   *  says across time zones: without it only the calendar days are. */
  now?: string
  /** The reader's offset now, minutes east of UTC like a workout's. The hours are held only with
   *  both this and `now`, and only when a session was trained in another zone. */
  tz_offset_minutes?: number
  /** The account's other goal states: the free week is one for all of them. */
  others?: readonly GoalState[]
}

export interface Target {
  reps?: number
  seconds?: number
  /** A set that decides the test: ask "did you do all of it, clean?" before it is ticked. */
  decides?: true
}

export interface Block {
  move: Move
  sets: Target[]
  rest: number
  /** Singles: stop as soon as one slows. */
  stopWhenSlow?: true
  /** Steps 2 and 3: what the sets ask of somebody who swaps to the knees. */
  knees?: number[]
}

export type SuggestionCode =
  | 'move_up' | 'early_test' | 'fewer_sets' | 'half_step' | 'step_back' | 'new_start_test' | 'long_step' | 'needs_closer'

export interface Suggestion {
  code: SuggestionCode
  /** The step one tap records as a move. */
  to?: number
}

/** 'lowerings_again': ten days or more without lowerings, so they start at 2 x 2 once more. */
export type Why = 'break' | 'long_break' | 'deload' | 'lowerings_again' | 'ended'

export interface FreeWeek {
  open: boolean
  /** The last free day; absent before the first goal workout. */
  until?: string
  /** Goal workouts done, all goals. */
  done: number
}

export type Next =
  /** 'old_test': the start test is over three weeks old and no session followed it. */
  | { kind: 'start_test'; why: 'long_break' | 'old_test'; away: number; free: FreeWeek }
  | { kind: 'reached'; free: FreeWeek }
  | {
    kind: 'session'
    step: number
    /** Record this as a move when the session is started: time away sends them a step back. */
    move?: { to: number; why: 'break' }
    /** 'due': under two this week. 'extra': a third one. 'wait': not today. */
    due: 'due' | 'extra' | 'wait'
    waits?: 'rest' | 'hard_work' | 'week_full'
    /** The first day nothing speaks against it, when waiting. */
    from?: string
    blocks: Block[]
    why: Why[]
    /** Days since the last goal session, when the break changes something. */
    away?: number
    test: readonly Need[][]
    passes: number
    suggestions: Suggestion[]
    /** The step has rows and the person has not said whether they can row: ask, store `state.row`. */
    askRow?: true
    free: FreeWeek
  }

/** `knee`: done on the knees for a height. `short`: the wall for the sofa arm, which passes nothing. */
interface Done { value: number; seconds: number; rpe?: number; confirmed?: true; knee?: true; short?: true }
interface Session {
  at: number
  day: string
  step: number
  lifts: Partial<Record<Move, Done[]>>
  /** A finished step done again: rest and the week's cap, never progress or a step back. */
  practice: boolean
  offset?: number
  /** Fewer sets than were asked, for whatever reason. */
  ended?: true
  /** Less than was asked, somewhere in it. */
  missed?: true
  /** Repetitions done on the knees at steps 2 and 3. */
  knees?: number[]
}

/** Whether less was done than the session asked for. One kept without that is taken as met. */
function fellShort(asked: Partial<Record<Move, number[]>> | undefined, lifts: Session['lifts'], standsFor: (m: Move) => Move): boolean {
  return Object.entries(asked ?? {}).some(([move, list]) => {
    const down = (values: number[]) => [...values].sort((a, b) => b - a)
    const done = down((lifts[standsFor(move as Move)] ?? []).map((d) => d.value))
    return down(list).some((value, i) => !(done[i] >= value))
  })
}

/** Whether a move got fewer sets than it was asked for. Nothing after such a session asks for more. */
function endedEarly(asked: Partial<Record<Move, number[]>> | undefined, lifts: Session['lifts'], standsFor: (m: Move) => Move): boolean {
  const sets: Partial<Record<Move, number>> = {}
  for (const [move, list] of Object.entries(asked ?? {})) {
    const as = standsFor(move as Move)
    sets[as] = (sets[as] ?? 0) + list.length
  }
  return Object.entries(sets).some(([move, n]) => (lifts[move as Move]?.length ?? 0) < n)
}

const ms = (iso: string) => Date.parse(iso)

/** One workout can be there twice, saved and still queued: the one changed last is read. With no
 *  telling which that is, the one that claims less, so that the order given never matters. */
function copiesByStart(workouts: readonly GoalWorkout[]): Map<number, GoalWorkout> {
  const changed = (w: GoalWorkout) => (w.changed_at ? ms(w.changed_at) : 0)
  const claims = (w: GoalWorkout) => total((w.exercises ?? []).flatMap((e) => (e.sets ?? []).map((x) => (x.reps ?? 0) + (x.duration ?? 0))))
  const wins = (a: GoalWorkout, b: GoalWorkout) =>
    changed(a) - changed(b) || claims(b) - claims(a) || JSON.stringify(b).localeCompare(JSON.stringify(a))
  const out = new Map<number, GoalWorkout>()
  for (const w of workouts) {
    const have = out.get(ms(w.started_at))
    if (!have || wins(w, have) > 0) out.set(ms(w.started_at), w)
  }
  return out
}

/** The goal sessions that are still there as workouts, oldest first. */
function sessionsOf(state: GoalState, workouts: readonly GoalWorkout[], moveOf: Input['moveOf']): Session[] {
  const byStart = copiesByStart(workouts)
  const out = new Map<number, Session>()
  for (const s of state.sessions ?? []) {
    const w = byStart.get(ms(s.started_at))
    if (!w) continue
    const lifts: Session['lifts'] = {}
    const height = state.goal === 'pushups' && s.step >= 2 && s.step <= 4 ? PUSHUPS[s.step - 1].work[0].move : undefined
    // The wall a step further back is offered first where the counter or the sofa arm is missing.
    const standsFor = (m: Move): Move =>
      (height && (m === 'knee_pushup' || (m === 'wall_pushup' && s.step <= 3)) ? height : m)
    // Each answer is used once.
    const answers = (s.confirmed ?? []).map((c) => ({ ...c, move: standsFor(c.move) }))
    const answered = (move: Move, value: number, seconds: number) => {
      const i = answers.findIndex((c) => c.move === move && (TIMED.includes(move) ? c.seconds : c.reps) === value
        && (move !== 'lowering' || (c.seconds ?? 0) === seconds))
      if (i < 0) return false
      answers.splice(i, 1)
      return true
    }
    for (const e of w.exercises ?? []) {
      let move = moveOf(e)
      if (!move) continue
      const knee = move === 'knee_pushup' && !!height && s.step <= 3
      // The wall is easier than the sofa arm: it keeps the sessions going and passes nothing there.
      const short = move === 'wall_pushup' && !!height && s.step === 3
      // Knees stand in for the hands at steps 2 to 4, where there is no safe surface: about as
      // heavy as a bench (STUDY), heavier than the steps below it.
      move = standsFor(move)
      for (const set of e.sets ?? []) {
        if (set.is_warmup) continue
        const value = (TIMED.includes(move) ? set.duration : set.reps) ?? 0
        if (value <= 0) continue
        const seconds = set.duration ?? 0
        ;(lifts[move] ??= []).push({ value, seconds, rpe: set.rpe, ...(answered(move, value, seconds) && { confirmed: true as const }), ...(knee && { knee: true as const }), ...(short && { short: true as const }) })
      }
    }
    const knees = height && s.step <= 3 ? (lifts[height] ?? []).filter((d) => d.knee).map((d) => d.value) : []
    out.set(ms(s.started_at), {
      at: ms(s.started_at), day: workoutDay(w), step: s.step, lifts, practice: !!s.practice, offset: w.tz_offset_minutes,
      ...(endedEarly(s.asked, lifts, standsFor) && { ended: true as const }),
      ...(fellShort(s.asked, lifts, standsFor) && { missed: true as const }), ...(knees.length && { knees }),
    })
  }
  return [...out.values()].sort((a, b) => a.at - b.at)
}

const values = (s: Session | undefined, move: Move) => (s?.lifts[move] ?? []).map((d) => d.value)
const best = (list: readonly number[]) => (list.length ? Math.max(...list) : 0)
const total = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)
const top = (list: readonly number[], n: number) => total([...list].sort((a, b) => b - a).slice(0, n))

/** On the knees at steps 2 and 3 the top of their own range is enough. */
const enough = (d: Done, need: Need) =>
  !!d.confirmed && !d.short && d.value >= (d.knee ? Math.min(need.value, KNEES.max) : need.value) && d.seconds >= (need.seconds ?? 0)

const meets = (s: Session, need: Need) => (s.lifts[need.move] ?? []).filter((d) => enough(d, need)).length >= need.sets

/** With no safe place to row, rows are no part of a test. Unanswered, they are. */
function passed(s: Session, step: Step, row: boolean | undefined): boolean {
  return step.test.some((group) => group.every((need) => meets(s, need) || (need.move === 'row' && row === false)))
}

/** A session with three floor push-ups in a row or more: singles are over (GUESS). */
const three = (s: Session) => best(values(s, 'floor_pushup')) >= SINGLES.sets_from

interface Score {
  /** The main work, and the best single effort: either going up is a gain. */
  work: number
  effort: number
  /** What a miss is read from, so that a session without a try is not a worse one. */
  load: number
}

/** `singles`: step 6 before three in a row. */
function score(goal: Goal, step: Step, s: Session, singles: boolean): Score {
  const of = (work: number, effort: number, load = work): Score => ({ work, effort, load })
  const main = values(s, step.work[0].move)
  if (goal === 'pushups') {
    const cap = step.work[0].max
    // Singles stop when one slows: their number and the best are the gain, the low step the load.
    if (singles) return of(main.length, best(main), total(values(s, TOP_UP.move)))
    // Past the top of the range is no more progress, except for step 7's try at ten.
    return of(total(main.map((v) => Math.min(v, cap))), step.step === 7 ? best(main) : Math.min(cap, best(main)))
  }
  if (step.step >= 4) {
    const lowered = total((s.lifts.lowering ?? []).map((d) => d.value * d.seconds))
    return of(lowered + top(values(s, 'assisted_pullup'), 3), best((s.lifts.lowering ?? []).map((d) => d.seconds)))
  }
  if (step.step === 3) return of(top(main, 3), best(main))
  // Step 2's work sets are all alike and its try is the longer one.
  if (step.step === 2) return of(main.length ? Math.min(...main) * main.length : 0, best(main))
  return of(top(main, 3), best(values(s, 'hang')))
}

/** Less in the sets both sessions have, of what a miss is read from. */
function less(goal: Goal, step: Step, now: Session, was: Session, singles: boolean): boolean {
  const moves: Move[] = goal === 'pushups' ? [singles ? TOP_UP.move : step.work[0].move]
    : step.step >= 4 ? ['lowering', 'assisted_pullup'] : [step.work[0].move]
  const max = goal === 'pushups' && !singles ? step.work[0].max : Infinity
  let a = 0
  let b = 0
  for (const move of moves) {
    const sizes = (x: Session) => (x.lifts[move] ?? [])
      .map((d) => (move === 'lowering' ? d.value * d.seconds : Math.min(d.value, max))).sort((m, n) => n - m)
    const n = Math.min(sizes(now).length, sizes(was).length)
    a += total(sizes(now).slice(0, n))
    b += total(sizes(was).slice(0, n))
  }
  return a < b
}

interface Standing {
  passes: number
  misses: number
  stale: number
  /** Set while the week with one set fewer runs: its first day. */
  deload?: string
  /** The week is over and nothing has beaten what was done before it. */
  offerBack: boolean
  /** No better for a long while, however it goes up and down: said at the last session. */
  plateau: boolean
  /** A pass has been taken away during this stay. */
  cost: boolean
}

/** Whether every set asked for was done and answered, in as many sets and no less each. */
function didAsAsked(s: Session, blocks: readonly Block[]): boolean {
  return blocks.every((block) => {
    const down = (values: number[]) => values.sort((a, b) => b - a)
    const done = down((s.lifts[block.move] ?? []).filter((d) => d.confirmed)
      .map((d) => (block.move === 'lowering' && d.seconds < block.sets[0].seconds! ? 0 : d.value)))
    const asked = down(block.sets.map((x) => (TIMED.includes(block.move) ? x.seconds! : x.reps!)))
    return asked.every((value, i) => done[i] >= value)
  })
}

/** Whether a session planned light, or cut short by a try, still shows what the passes before it
 *  showed: it was done as asked (`asked`), or its sets reach the test. */
function holds(goal: Goal, step: Step, s: Session, previous: Session | undefined, row: boolean | undefined, singles: boolean,
  asked: (s: Session) => Block[]): boolean {
  // The lowerings start again after such a gap, so doing as asked shows nothing about them.
  if (!(goal === 'pullup' && step.step === 4) && didAsAsked(s, asked(s))) return true
  const down = !!previous && less(goal, step, s, previous, singles)
  return step.test.some((group) => group.every((need) => {
    if (need.move === 'row' && row === false) return true
    // A move the work never does at the test number shows itself by not falling. A hang held at
    // a share of the best is only shown by doing as asked.
    if (!step.work.some((w) => w.move === need.move)) return !down
    if (need.move === 'hang') return false
    const done = s.lifts[need.move] ?? []
    const reaches = (d: Done) => enough(d, need)
    // A test of one set asks for one set.
    return need.sets === 1 ? done.some(reaches) : done.length > 0 && done.every(reaches)
  }))
}

/** Walks the sessions of one stay on a step. `eased` sessions say nothing about progress.
 *  `inARow`: three floor push-ups in a row were done before this stay. */
function standing(
  goal: Goal, step: Step, stint: readonly Session[], eased: Set<Session>, row: boolean | undefined,
  today: string, inARow: boolean, short: ReadonlySet<Session>, broke: ReadonlySet<Session>,
  asked: (s: Session) => Block[],
): Standing {
  const s: Standing = { passes: 0, misses: 0, stale: 0, offerBack: false, plateau: false, cost: false }
  /** Time away, or a weak session, took the passes. */
  const clear = () => {
    s.cost ||= s.passes > 0
    s.passes = 0
  }
  // The sessions since the last break or lighter week: a dip after one is not a plateau.
  let series: Score[] = []
  let said = 0
  const afresh = () => { series = []; said = 0; s.plateau = false }
  let last: Score | undefined
  /** The session misses are read against: the one before, with a try or without. */
  let previous: Session | undefined
  let lastSingles = false
  const high = { work: 0, effort: 0 }
  for (const session of stint) {
    // Three weeks away: nothing passed before it still runs.
    if (broke.has(session)) clear()
    // A session planned light says nothing either way; what was earned before it stands, and the
    // rest it came after served as the lighter week.
    if (eased.has(session)) {
      Object.assign(s, { misses: 0, deload: undefined })
      if (!holds(goal, step, session, previous, row, lastSingles, asked)) clear()
      previous = session
      // A dip after a break is not a plateau.
      afresh()
      continue
    }
    if (s.misses >= LIMITS.missesInRow && !s.deload) s.deload = session.day
    if (s.deload && daysBetween(s.deload, session.day) < LIMITS.deloadDays) continue
    if (s.deload) {
      Object.assign(s, { deload: undefined, misses: 0, offerBack: true })
      afresh()
    }
    const miss = previous && short.has(previous) !== short.has(session)
      ? less(goal, step, session, previous, lastSingles)
      : undefined
    // A session a try had started is one set short of what it would have been: it shows no gain and
    // passes nothing, and a drop in the sets it has is still a miss.
    if (short.has(session)) {
      const down = previous && less(goal, step, session, previous, lastSingles)
      if (previous) s.misses = down ? s.misses + 1 : 0
      if (down && !holds(goal, step, session, previous, row, lastSingles, asked)) clear()
      previous = session
      s.plateau = false
      continue
    }
    s.passes = passed(session, step, row) ? s.passes + 1 : 0
    const singles = goal === 'pushups' && step.step === 6 && !inARow
    if (goal === 'pushups' && step.step === 6) inARow ||= three(session)
    const now = score(goal, step, session, singles)
    // Singles and sets are not the same numbers.
    if (singles !== lastSingles) Object.assign(high, { work: 0, effort: 0 })
    if (singles !== lastSingles) {
      last = undefined
      afresh()
    }
    lastSingles = singles
    s.misses = (miss ?? (!!last && now.load < last.load)) ? s.misses + 1 : 0
    previous = session
    // Better than the best, or than last time: climbing back after a dip is not failure.
    const gained = now.work > high.work || now.effort > high.effort
      || (!!last && (now.work > last.work || (last.effort > 0 && now.effort > last.effort)))
    s.stale = gained || s.passes ? 0 : s.stale + 1
    if (gained) s.offerBack = false
    high.work = Math.max(high.work, now.work)
    high.effort = Math.max(high.effort, now.effort)
    last = now
    series.push(now)
    const before = series.slice(0, -LIMITS.plateau)
    const lately = series.slice(-LIMITS.plateau)
    const flat = before.length > 0 && !s.passes
      && (['work', 'effort'] as const).every((k) => best(lately.map((x) => x[k])) <= best(before.map((x) => x[k])))
    // Said once, then not again for as many sessions.
    s.plateau = flat && (!said || series.length - said >= LIMITS.plateau)
    if (s.plateau) said = series.length
  }
  // The lighter week is over and no session has followed it yet.
  if (s.deload && daysBetween(s.deload, today) >= LIMITS.deloadDays) {
    Object.assign(s, { deload: undefined, misses: 0, offerBack: true })
    afresh()
  }
  return s
}

const REST_BEFORE_TRY = 180

interface Plan {
  goal: Goal
  step: Step
  /** The last session at this step; undefined starts from the bottom. */
  last?: Session
  /** Every session at this step since the last long break, oldest first. */
  here: readonly Session[]
  /** Every session since the last long break: older ones say nothing about what can be done now. */
  all: readonly Session[]
  /** A first time back, or a lighter week: last time's numbers, not one more. */
  hold: boolean
  /** Coming back to a step left earlier: two under what was done there. */
  down: number
  fewer: boolean
  today: string
  row: boolean | undefined
  /** A try was made today: it started this session, so one set fewer. */
  triedToday?: boolean
  /** What a practice session since the last real one lowered: two over that at most, too. */
  practised?: number
  /** The newest session with lowerings, practice included. */
  lowered?: Session
  /** A start test or a passed try showed five on the floor. */
  shown: boolean
}

/** What was done of a move the last time it was done at this step. */
function lastDone(p: Plan, move: Move): number[] {
  for (let i = p.here.length - 1; i >= 0; i--) if (p.here[i].lifts[move]?.length) return values(p.here[i], move)
  return []
}

/** Whether the session that was last done of a move fell short of what it asked. */
const missedLast = (p: Plan, move: Move) => !![...p.here].reverse().find((s) => s.lifts[move]?.length)?.missed

/** What was done of a move the very last time, at whatever step: nothing asks more than two over. */
function lastAnywhere(p: Plan, move: Move): number[] {
  for (let i = p.all.length - 1; i >= 0; i--) if (p.all[i].lifts[move]?.length) return values(p.all[i], move)
  return []
}

/** Each set: last time's plus one, up to the top. A set not done last time takes the lowest done. */
function climb(p: Plan, w: Work, sets = w.sets): number[] {
  const done = lastDone(p, w.move)
  // A move new to this step, or done less since, starts no further on than it was left.
  const lately = lastAnywhere(p, w.move)
  // A hang grows by seconds, the rest by one. After a miss it is what was done, not one more.
  const by = TIMED.includes(w.move) && w.move !== 'top_hold' ? HANG_BY : 1
  const cap = lately.length ? best(lately) + Math.max(2, by) : Infinity
  const more = p.hold || missedLast(p, w.move) ? 0 : by
  return Array.from({ length: sets }, (_, i) => {
    if (!done.length) return Math.min(w.min, cap)
    const was = done[i] ?? Math.min(...done)
    if (p.down) return Math.min(cap, Math.max(Math.min(w.min, was), Math.min(w.max, was) - p.down))
    return Math.max(1, Math.min(cap, w.max, was + more))
  })
}

const targets = (p: Plan, move: Move, list: number[]): Target[] => {
  return list.map((v) => {
    const set = TIMED.includes(move) ? { seconds: v } : { reps: v }
    return { ...set, ...(isDeciding(p.step.test, move, set) && { decides: true as const }) }
  })
}

/** Whether to put a deciding try first: the first session ready for one, then every other one,
 *  so that it is never a test every time; and again after a pass, to make it two running. */
function tryNow(p: Plan, ready: (s: Session) => boolean): boolean {
  if (p.fewer || p.hold || p.down || !p.last) return false
  if (passed(p.last, p.step, p.row)) return true
  let run = 0
  while (run < p.here.length && ready(p.here[p.here.length - 1 - run])) run++
  return run % 2 === 1
}

function lowerings(p: Plan, block: Work): Block {
  const ladder = LOWERINGS[p.step.step === 4 ? 4 : 5]
  const last = [...p.all].reverse().find((s) => s.lifts.lowering?.length)
  let level = 0
  /** What was really lowered last time, lately: the next is two more at most. */
  let count: number | undefined
  if (last && daysBetween(last.day, p.today) < LIMITS.eased) {
    const done = last.lifts.lowering!
    count = total(done.map((d) => d.value))
    // The one long lowering at step 5 stands for the three it took the place of, when the others
    // were done as threes.
    const long = done.filter((d) => d.value === 1 && d.seconds >= 6)
    const stands = p.step.step >= 5 && long.length === 1 && done.length >= 3 && done.every((d) => d === long[0] || d.value >= 3)
    const reached = stands ? count + 2 : count
    const secs = Math.min(...done.map((d) => d.seconds))
    let met = -1
    ladder.forEach((l, i) => { if (reached >= total(l.reps) && secs >= l.seconds) met = i })
    level = Math.max(0, Math.min(ladder.length - 1, met + (p.hold || last.missed ? 0 : 1)))
  }
  const { reps, seconds } = ladder[level]
  const kept = p.fewer && reps.length > 2 ? reps.slice(0, -1) : reps
  const sets: Target[] = kept.map((n) => ({ reps: n, seconds, ...(isDeciding(p.step.test, 'lowering', { reps: n, seconds }) && { decides: true as const }) }))
  // Step 5, at the top of the ladder: the first set is one long lowering on the way to 8 s.
  if (p.step.step === 5 && level === ladder.length - 1 && !p.fewer && !p.hold) {
    const longest = best(p.all.flatMap((s) => (s.lifts.lowering ?? []).filter((d) => d.value === 1).map((d) => d.seconds)))
    const goes = Math.min(8, Math.max(seconds, longest) + 1)
    sets[0] = { reps: 1, seconds: goes, ...(isDeciding(p.step.test, 'lowering', { reps: 1, seconds: goes }) && { decides: true as const }) }
  }
  // At most a second longer than the longest of the last time.
  const longest = best((p.lowered?.lifts.lowering ?? []).map((d) => d.seconds))
  if (longest) {
    sets.forEach((set, i) => {
      if (set.seconds! <= longest + 1) return
      const slower = { reps: set.reps!, seconds: longest + 1 }
      sets[i] = { ...slower, ...(isDeciding(p.step.test, 'lowering', slower) && { decides: true as const }) }
    })
  }
  if (p.practised !== undefined) count = Math.min(count ?? p.practised, p.practised)
  if (count !== undefined) {
    let over = total(sets.map((s) => s.reps!)) - count - 2
    for (let i = sets.length - 1; over > 0 && i >= 0; i--) {
      const less = Math.min(over, sets[i].reps!)
      sets[i] = { reps: sets[i].reps! - less, seconds: sets[i].seconds }
      over -= less
    }
    return { move: 'lowering', sets: sets.filter((s) => s.reps! > 0), rest: block.rest }
  }
  return { move: 'lowering', sets, rest: block.rest }
}

/** The knees' own numbers at steps 2 and 3: one more than the last time on them, or what was done. */
function kneeTargets(p: Plan, sets: number): number[] {
  const last = [...p.here].reverse().find((s) => s.knees)
  return Array.from({ length: sets }, (_, i) => {
    const was = last?.knees![i] ?? (last && Math.min(...last.knees!))
    return was === undefined ? KNEES.min : Math.max(1, Math.min(KNEES.max, was + (p.hold || last!.missed ? 0 : 1)))
  })
}

/** The try is the first set of the day's session. Lowerings keep their own, smallest, dose. */
function afterTry(p: Plan, blocks: Block[]): Block[] {
  const i = p.triedToday ? blocks.findIndex((b) => b.move !== 'lowering' && b.sets.length > 1) : -1
  return i < 0 ? blocks : blocks.map((b, at) => (at === i ? { ...b, sets: b.sets.slice(0, -1) } : b))
}

function blocksFor(p: Plan): Block[] {
  const n = (w: Work) => (p.fewer ? Math.max(1, w.sets - 1) : w.sets)
  const block = (w: Work, list: number[], rest = w.rest): Block => ({ move: w.move, sets: targets(p, w.move, list), rest })
  const { step } = p

  if (p.goal === 'pushups' && step.step === 6) {
    const floor = step.work[0]
    const done = lastDone(p, 'floor_pushup')
    const fromTest = p.shown
    const inARow = p.all.some(three)
    let main: Block
    if (!fromTest && !inARow) {
      const count = p.fewer ? SINGLES.sets - 1 : SINGLES.sets
      // All five done last time: the first one may go one further, on the way to three in a row.
      const first = !p.hold && !p.down && done.length >= SINGLES.sets ? best(done) + 1 : 1
      main = block(floor, Array.from({ length: count }, (_, i) => (i ? 1 : first)), SINGLES.rest)
      main.stopWhenSlow = true
    } else {
      // Five on the floor in the start test: sets of 3. Out of singles: sets of 2.
      const first = fromTest ? 3 : floor.min
      const fresh = fromTest || !done.length || done.filter((v) => v >= floor.min).length < 2
      main = block(floor, fresh ? Array(n(floor)).fill(first) : climb(p, floor, n(floor)))
    }
    const planned = total(main.sets.map((s) => s.reps!))
    const low = lastAnywhere(p, TOP_UP.move)
    const share = Math.max(TOP_UP.min, Math.min(TOP_UP.max, Math.round((TOP_UP.total - planned) / TOP_UP.sets)))
    const each = low.length ? Math.min(share, Math.min(...low) + 2) : share
    const sets = p.fewer ? TOP_UP.sets - 1 : TOP_UP.sets
    return [main, { move: TOP_UP.move, sets: Array.from({ length: sets }, () => ({ reps: each })), rest: floor.rest }]
  }

  if (p.goal === 'pushups') {
    const work = step.work[0]
    const list = climb(p, work, n(work))
    if (step.step === 7) {
      // Every set at the top: one fresh set of 10 first.
      const ready = (s: Session) => values(s, work.move).filter((v) => v >= work.max).length >= work.sets
      if (tryNow(p, ready)) list[0] = step.test[0][0].value
    }
    const out = [block(work, list)]
    if (step.step === 2 || step.step === 3) out[0].knees = kneeTargets(p, list.length)
    if (step.step === 5 && p.last && !p.fewer && !p.down && list.every((v) => v >= work.max)) {
      out.push({ move: 'floor_pushup', sets: [{ reps: 1, decides: true }], rest: REST_BEFORE_TRY })
    }
    return out
  }

  const out: Block[] = []
  for (const work of step.work) {
    if (work.move === 'lowering') out.push(lowerings(p, work))
    else if (work.move === 'hang') {
      const seen = best(p.all.flatMap((s) => values(s, 'hang'))) || ASSUMED_HANG
      const was = lastAnywhere(p, 'hang')
      // Two thirds of the best (ONE COACH), and never more than two over what was held last time.
      const by = missedLast(p, 'hang') ? 0 : HANG_BY
      const share = Math.max(work.min, Math.min(Math.round((seen * 2) / 3), was.length ? Math.min(...was) + by : Infinity))
      const list: number[] = Array(n(work)).fill(share)
      if (tryNow(p, () => true)) list[0] = Math.min(work.max, seen + HANG_BY)
      out.push(block(work, list))
    } else if (work.move === 'top_hold') {
      const done = lastDone(p, 'top_hold')
      // Four short holds at first, three once every one is past them.
      const three = done.length > 0 && Math.min(...done) >= work.min + 1
      out.push(block(work, climb(p, work, (three ? 3 : work.sets) - (p.fewer ? 1 : 0))))
    } else if (work.move === 'pullup') {
      out.push(block(work, [1]))
    } else out.push(block(work, climb(p, work, n(work))))
  }
  if (step.step === 1) {
    const work0 = step.work[0]
    const ready = (s: Session) => values(s, 'feet_hang').filter((v) => v >= HANG_TRY.from).length >= work0.sets
    if (tryNow(p, ready)) {
      const was = best(p.all.flatMap((s) => values(s, 'hang')))
      out.unshift({ move: 'hang', sets: targets(p, 'hang', [was ? Math.min(20, was + HANG_BY) : HANG_TRY.first]), rest: REST_BEFORE_TRY })
    }
  }
  // Nothing to row with: the feet-helped pull-up is the pulling there is.
  if (p.row === false && step.step >= 2 && !step.work.some((w) => w.move === HELPED.move)) {
    out.push(block(HELPED, climb(p, HELPED, n(HELPED))))
  }
  return out
}

const loweringStep = (goal: Goal, step: number) => goal === 'pullup' && step >= 4

/** A hard day of the muscles the goal uses, by the exercise's main muscle. */
const MUSCLES: Record<Goal, readonly string[]> = {
  pushups: ['chest', 'triceps', 'shoulders'],
  pullup: ['lats', 'middle-back', 'biceps'],
}
const isHard = (w: Trained, goal: Goal) => (w.exercises ?? [])
  .filter((e) => MUSCLES[goal].includes(e.exercise?.muscle_group))
  .reduce((n, e) => n + (e.sets ?? []).filter((s) => !s.is_warmup).length, 0) >= LIMITS.hardSets

export function freeWeek(
  states: readonly GoalState[], workouts: readonly Trained[], today: string,
): FreeWeek {
  const byStart = copiesByStart(workouts)
  const days = new Map<number, string>()
  for (const s of states.flatMap((x) => x.sessions ?? [])) {
    const w = byStart.get(ms(s.started_at))
    if (w) days.set(ms(s.started_at), workoutDay(w))
  }
  const sorted = [...days.values()].sort()
  if (!sorted.length) return { open: true, done: 0 }
  const until = addDays(sorted[0], LIMITS.freeDays - 1)
  return { open: today <= until || sorted.length < LIMITS.freeSessions, until, done: sorted.length }
}

const newestLowered = (taken: readonly Session[]) => [...taken].reverse().find((s) => s.lifts.lowering?.length)

/** The lowerings of a practice session that is newer than any real one, and recent. */
function practised(taken: readonly Session[], today: string): number | undefined {
  const last = [...taken].reverse().find((s) => s.lifts.lowering?.length)
  return last?.practice && daysBetween(last.day, today) < LIMITS.eased ? total(last.lifts.lowering!.map((d) => d.value)) : undefined
}

/** Whether the rules let anybody train on a day: rest between goal sessions and after hard pressing
 *  or pulling, and the week's cap. */
const HOUR = 3_600_000

function waiting(
  state: GoalState, workouts: readonly GoalWorkout[], taken: readonly Session[], today: string, step: number,
  now: string | undefined, offset: number | undefined,
): { due: 'due' | 'extra' | 'wait'; waits?: 'rest' | 'hard_work' | 'week_full'; from?: string } {
  const goalStarts = new Set((state.sessions ?? []).map((s) => ms(s.started_at)))
  const hard = workouts.filter((w) => !goalStarts.has(ms(w.started_at)) && isHard(w, state.goal)).map((w) => workoutDay(w))
  const cap = Math.min(state.days ?? LIMITS.maxPerWeek, loweringStep(state.goal, step) ? LIMITS.loweringPerWeek : LIMITS.maxPerWeek)
  /** Trained where the clock was more than an hour off the reader's: an hour is the clocks changing. */
  const away = (s: Session) => s.offset !== undefined && Math.abs(s.offset - offset!) > 60
  const blocked = (day: string, at: number | undefined): 'rest' | 'week_full' | 'hard_work' | undefined => {
    // A day after the reader's, from somewhere further east, counts as today: daysBetween says 0.
    // Two calendar days is the most the world's zones can differ; further ahead is a wrong date.
    const furthest = addDays(day, 2)
    const near = (d: string, n: number) => d <= furthest && daysBetween(d, day) < n
    // Either side, so that a date far ahead blocks nothing.
    const within = (s: Session, hours: number) => at !== undefined && Math.abs(at - s.at) < hours * HOUR
    if (taken.some((s) => near(s.day, LIMITS.daysApart) || (within(s, LIMITS.hoursApart) && away(s)))) return 'rest'
    if (taken.filter((s) => near(s.day, 7)).length >= cap) return 'week_full'
    if (loweringStep(state.goal, step)) {
      const week = taken.filter((s) => s.lifts.lowering?.length && within(s, 7 * 24))
      if (week.length >= LIMITS.loweringPerWeek && week.some(away)) return 'week_full'
    }
    if (hard.some((d) => near(d, LIMITS.daysApart))) return 'hard_work'
    return undefined
  }
  const timed = now !== undefined && offset !== undefined
  const waits = blocked(today, timed ? ms(now) : undefined)
  if (!waits) return { due: taken.filter((s) => daysBetween(s.day, today) < 7).length < (state.days ?? LIMITS.perWeek) ? 'due' : 'extra' }
  // The first day with any time on it that is open: its last minute says so. Today can be it.
  const lastMinute = (day: string) => (timed ? ms(`${day}T23:59:00Z`) - offset * 60_000 : undefined)
  let from = today
  while (blocked(from, lastMinute(from))) from = addDays(from, 1)
  return { due: 'wait', waits, from }
}

/** Today, or from further east: see `waiting` for the two days. */
const isToday = (day: string, today: string) => day <= addDays(today, 2) && daysBetween(day, today) === 0

/** Ten to twenty days, twice in the last four gaps, is how often this person trains, not a break. */
const rhythm = (gap: number) => gap >= LIMITS.eased && gap < LIMITS.stepBack
/** `gaps` end with the one asked about. */
const light = (gaps: readonly number[]) => {
  const gap = gaps[gaps.length - 1]
  return gap >= LIMITS.eased && !(rhythm(gap) && gaps.slice(-4).filter(rhythm).length >= 2)
}
/** The days between sessions, oldest first. */
const gapsOf = (all: readonly Session[]) => all.map((s, i) => (i ? daysBetween(all[i - 1].day, s.day) : 0))

export function nextFor(input: Input): Next {
  const { state, workouts, today, moveOf, others = [] } = input
  const free = freeWeek([state, ...others], workouts, today)
  const plan = PLANS[state.goal]
  const at = (n: number) => plan[Math.max(1, Math.min(plan.length, n)) - 1]
  // Every goal workout there is takes a day; only one with work in it says anything else.
  const taken = sessionsOf(state, workouts, moveOf)
  const all = taken.filter((s) => !s.practice && Object.keys(s.lifts).length)

  const final = at(plan.length)
  if (all.some((s) => s.step === final.step && passed(s, final, state.row))) return { kind: 'reached', free }

  const { step: stood, last: move, moves } = standsAt(state)
  const current = at(stood).step
  // A clock ahead must not put a move in the future.
  const movedOn = move && (move.day < today ? move.day : today)

  const lastOne = all[all.length - 1]
  if (!lastOne) {
    // Nothing done on it yet: the start test, or the step last chosen, is only good for so long.
    const age = daysBetween(movedOn && movedOn > state.began ? movedOn : state.began, today)
    if (age > LIMITS.testGood) return { kind: 'start_test', why: 'old_test', away: age, free }
  }
  const away = lastOne ? daysBetween(lastOne.day, today) : 0
  // A long break is answered by a start test taken in it, and for as long as that test is good.
  const retested = !!movedOn && !!lastOne && daysBetween(lastOne.day, movedOn) >= LIMITS.retest
    && daysBetween(movedOn, today) <= LIMITS.testGood
  if (away >= LIMITS.retest && !retested) return { kind: 'start_test', why: 'long_break', away, free }

  // Sessions that were planned light: the first back, and the second after a long break.
  const gaps = gapsOf(all)
  const eased = new Set<Session>()
  const broke = new Set<Session>()
  let since = 0
  all.forEach((s, i) => {
    if (all[i - 1]?.ended || light(gaps.slice(Math.max(0, i - 3), i + 1)) || gaps[i - 1] >= LIMITS.retest) eased.add(s)
    if (gaps[i] >= LIMITS.retest) since = i
    if (gaps[i] >= LIMITS.stepBack) broke.add(s)
  })
  /** What still says what the person can do: nothing from before a long break. */
  const fresh = away >= LIMITS.retest ? [] : all.slice(since)
  const back1 = !!lastOne && light([...gaps, away])
  /** The last one was left early: one set fewer, what was really done, and no test. */
  const returning = !!lastOne?.ended

  // A step chosen well into the break has answered it; so has a step back made from the tenth day
  // of it, as long as it was not taken back.
  const answered = !!lastOne && moves.some((m) => {
    if (m.after !== undefined ? !(ms(m.after) >= lastOne.at) : ms(m.at) <= lastOne.at) return false
    const days = daysBetween(lastOne.day, m.day < today ? m.day : today)
    return days >= LIMITS.stepBack
      || (days >= LIMITS.eased && m.to < m.from && current <= m.to)
  })
  const back = away >= LIMITS.stepBack && away < LIMITS.retest && !answered && current > 1
  const step = at(back ? current - 1 : current)
  // What was trained since the move that put them here: after the last session its phone knew of.
  const onIt = (s: Session) => !back && (!move || (move.after !== undefined ? !(s.at <= ms(move.after)) : s.at >= ms(move.at)))
  const here = fresh.filter((s) => s.step === step.step)
  const stint = here.filter(onIt)
  const tryDays = new Set((state.tries ?? []).map((t) => t.day))
  const short = new Set(all.filter((s) => tryDays.has(s.day)))
  const shownRow = (b: Block) => b.move !== 'row' || state.row !== false
  /** What a light session was asked for, worked out as it was on its day. */
  const asked = (s: Session): Block[] => {
    const before = fresh.filter((x) => x.at < s.at)
    const then = before.filter((x) => x.step === step.step)
    const earlier = taken.filter((x) => x.at < s.at)
    const plan: Plan = {
      goal: state.goal, step, last: then[then.length - 1], here: then, all: before, today: s.day, row: state.row,
      hold: true, down: 0, fewer: true, shown: false,
      practised: practised(earlier, s.day), lowered: newestLowered(earlier),
      triedToday: (state.tries ?? []).some((t) => t.day === s.day),
    }
    return afterTry(plan, blocksFor(plan).filter(shownRow))
  }
  const stands = standing(state.goal, step, stint, eased, state.row, today,
    fresh.some((s) => !onIt(s) && three(s)), short, broke, asked)

  const why: Why[] = []
  const longBreak = away >= LIMITS.retest || gaps[all.length - 1] >= LIMITS.retest
  const deload = !back1 && (!!stands.deload || stands.misses >= LIMITS.missesInRow)
  if (longBreak) why.push('long_break')
  else if (back1) why.push('break')
  if (deload) why.push('deload')
  if (returning) why.push('ended')
  const fewer = why.length > 0

  const last = stint[stint.length - 1] ?? here[here.length - 1]
  const planned: Plan = {
    goal: state.goal, step, last, here, all: fresh, today, row: state.row,
    hold: back1 || deload || returning,
    down: !stint.length && last ? 2 : 0,
    fewer,
    practised: practised(taken, today),
    lowered: newestLowered(taken),
    // Until the first session after it, what a test showed counts over anything older.
    shown: move ? !stint.length && (!!move.test || (state.tries ?? []).some((t) => t.ok && t.to === move.to && t.day === move.day))
      : !fresh.length,
    triedToday: (state.tries ?? []).some((t) => isToday(t.day, today)),
  }
  const blocks = afterTry(planned, blocksFor(planned).filter((b) => b.move !== 'row' || state.row !== false))

  // Lowerings start over after ten days without, whatever else the gap means.
  const lowered = [...all].reverse().find((s) => s.lifts.lowering?.length)
  if (blocks.some((b) => b.move === 'lowering') && lowered && daysBetween(lowered.day, today) >= LIMITS.eased) {
    why.push('lowerings_again')
  }

  const suggestions: Suggestion[] = []
  const up = step.step < plan.length ? step.step + 1 : undefined
  // Lowerings start again after ten days without, so gaps that long at their first step can keep
  // somebody there for good. Never without being told: they go on, or step back.
  const days = here.map((s) => s.day)
  const apart = days.map((day, i) => daysBetween(day, days[i + 1] ?? today))
  const closer = state.goal === 'pullup' && step.step === 4 && stands.passes < PASSES_NEEDED
    // Twice in the last four, or once where it has already cost a pass.
    && apart.slice(-4).filter((gap) => gap >= LIMITS.eased).length >= (stands.cost ? 1 : 2)
  if (closer && !returning) suggestions.push({ code: 'needs_closer', to: step.step - 1 })
  if (!back1 && !returning && up && !back) {
    const latest = stint[stint.length - 1]
    const work = step.work[0]
    const easy = state.goal === 'pushups' && step.step <= 4 && latest && !eased.has(latest)
      && (latest.lifts[work.move] ?? []).filter((d) => d.confirmed && d.value >= work.max && d.rpe && d.rpe <= LIMITS.easyRpe).length >= work.sets
    if (stands.passes >= PASSES_NEEDED) suggestions.push({ code: 'move_up', to: up })
    else if (easy) suggestions.push({ code: 'early_test', to: up })
  }
  if (deload) suggestions.push({ code: 'fewer_sets' })
  // Neither a step back twice nor a new start test beside it: the gaps are the reason.
  if (!back1 && !deload && !returning && !suggestions.length) {
    if (stands.offerBack && step.step > 1) suggestions.push({ code: 'step_back', to: step.step - 1 })
    const between = state.goal === 'pushups' && step.step >= 2 && step.step <= 5
    // Not beside the step back a lighter week ends with: two answers to one thing.
    if ((between && !stands.offerBack && stands.stale >= LIMITS.halfStep) || stands.stale >= LIMITS.noGain || stands.plateau) {
      // No start test reaches the last steps, so taking one could only send them back.
      const last = step.step >= (state.goal === 'pushups' ? 7 : 5)
      if (!last) suggestions.push({ code: between ? 'half_step' : 'new_start_test' })
      else if (!suggestions.length) suggestions.push({ code: 'long_step', to: step.step - 1 })
    }
  }

  return {
    kind: 'session',
    step: step.step,
    ...(back && { move: { to: step.step, why: 'break' as const } }),
    ...waiting(state, workouts, taken, today, step.step, input.now, input.tz_offset_minutes),
    blocks,
    why,
    ...((back1 || longBreak) && { away }),
    test: step.test,
    passes: back || away >= LIMITS.stepBack ? 0 : Math.min(PASSES_NEEDED, stands.passes),
    suggestions,
    ...(state.row === undefined && step.work.some((w) => w.move === 'row') && { askRow: true as const }),
    free,
  }
}

export interface Practice {
  step: number
  due: 'due' | 'extra' | 'wait'
  waits?: 'rest' | 'hard_work' | 'week_full'
  from?: string
  blocks: Block[]
  free: FreeWeek
}

/** A finished step done again: an ordinary session of it at last time's numbers, with no test in
 *  it. Record it with `practice: true`. Null when the step is not finished, or when a long break or
 *  an old start test has to be answered first. Once the goal is reached it never closes: time away
 *  counts from any session, and after a long break it starts from the bottom. */
export function practiceFor(input: Input, step: number): Practice | null {
  const { state, workouts, today, moveOf } = input
  const next = nextFor(input)
  const plan = PLANS[state.goal]
  if (next.kind === 'start_test' || !plan[step - 1] || (next.kind === 'session' && step >= next.step)) return null
  const reached = next.kind === 'reached'
  const taken = sessionsOf(state, workouts, moveOf)
  const worked = taken.filter((s) => Object.keys(s.lifts).length)
  const all = reached ? worked : worked.filter((s) => !s.practice)
  const gaps = gapsOf(all)
  const away = all.length ? daysBetween(all[all.length - 1].day, today) : 0
  const gone = away >= LIMITS.retest
  if (gone && !reached) return null
  let since = 0
  gaps.forEach((gap, i) => { if (gap >= LIMITS.retest) since = i })
  // Practice starts from what was last done at all, an earlier practice included.
  const lately = gone ? [] : worked.filter((s) => !all.length || s.at >= all[since].at)
  const here = lately.filter((s) => s.step === step)
  // As light as today's plan.
  const fewer = next.kind === 'session'
    ? next.why.some((w) => w !== 'lowerings_again')
    : !!all.length && (light([...gaps, away]) || gaps[all.length - 1] >= LIMITS.retest)
  const planned: Plan = {
    goal: state.goal, step: plan[step - 1], last: here[here.length - 1], here, all: lately, today, row: state.row,
    hold: true, down: 0, fewer, practised: practised(taken, today), lowered: newestLowered(taken), shown: false,
    triedToday: (state.tries ?? []).some((t) => isToday(t.day, today)),
  }
  const blocks = afterTry(planned, blocksFor(planned).filter((b) => b.move !== 'row' || state.row !== false))
    .map((b) => ({ ...b, sets: b.sets.map(({ decides: _, ...set }) => set) }))
  const current = next.kind === 'session' ? next.step : plan.length
  const limit = loweringStep(state.goal, step) ? step : current
  return { step, ...waiting(state, workouts, taken, today, limit, input.now, input.tz_offset_minutes), blocks, free: next.free }
}

/** What shows a later step is within reach: the same as in the start test. */
export type Proof =
  /** Five clean ones at the height of this step, with about two left. */
  | { ask: 'five'; level: number }
  | { ask: 'hang_seconds'; atLeast: number }
  | { ask: 'hold_seconds'; atLeast: number }

export interface Jump {
  step: number
  proof: Proof
}

/** The later steps that may be tried today. Passed: record a move to the step. Failed: nothing.
 *  Never on a rest day or after a break or in a lighter week; the floor only from the step before
 *  it; the pull-up's lowerings only from the hold, and nothing past them, as in the start test. */
export function jumpsFor(input: Input): Jump[] {
  const next = nextFor(input)
  if (next.kind !== 'session' || next.due === 'wait' || next.why.length || next.move) return []
  const tries = input.state.tries ?? []
  // One try a day in all; a plate that was not passed waits a week.
  if (tries.some((t) => isToday(t.day, input.today))) return []
  // And with it every plate above.
  const failed = Math.min(...tries.filter((t) => !t.ok && t.day <= addDays(input.today, 2)
    && daysBetween(t.day, input.today) < LIMITS.retryDays).map((t) => t.to))
  const open = (jumps: Jump[]) => jumps.filter((j) => j.step < failed)
  // A try costs its session a set, so after a failed one a full session comes first: else nothing
  // could ever be passed by somebody who tries every time.
  const done = sessionsOf(input.state, input.workouts, input.moveOf).filter((s) => !s.practice && Object.keys(s.lifts).length)
  const lastDay = done[done.length - 1]?.day
  if (tries.some((t) => !t.ok && t.day === lastDay)) return []
  const at = next.step
  if (input.state.goal === 'pushups') {
    const five = (step: number): Jump => ({ step, proof: { ask: 'five', level: step } })
    // 2 to 5 from anywhere below, 6 (the floor) from 5 only.
    return open([2, 3, 4, 5].filter((s) => s > at).map(five).concat(at === 5 ? [five(6)] : []))
  }
  const jumps: Jump[] = []
  if (at < 2) jumps.push({ step: 2, proof: { ask: 'hang_seconds', atLeast: 20 } })
  if (at < 3) jumps.push({ step: 3, proof: { ask: 'hang_seconds', atLeast: 30 } })
  if (at === 3) jumps.push({ step: 4, proof: { ask: 'hold_seconds', atLeast: 5 } })
  return open(jumps)
}

/** The lifts of today's planned day the session replaces, so they are left out, not added to:
 *  push-ups, dips and flat presses for the push-up goal; for the pull-up one row where the session
 *  has rows, and from step 4 the pulldowns and pull-ups. */
export function leaveOut<T extends { exercise?: Pick<Exercise, 'name' | 'catalog_name'> }>(
  goal: Goal, blocks: readonly Block[], lifts: readonly T[], step: number,
): T[] {
  const name = (l: T) => (l.exercise?.catalog_name ?? l.exercise?.name ?? '').toLowerCase()
  // Every push-up, and the presses on the flat: bench, chest and floor.
  if (goal === 'pushups') {
    return lifts.filter((l) => /push[- ]?ups?\b|\bdips?\b/.test(name(l))
      || (/(bench|chest|floor) press/.test(name(l)) && !/incline|decline|shoulder/.test(name(l))))
  }
  // The plan's first steps hardly pull yet, so the pulldown stays in them.
  const out = step < 4 ? [] : lifts.filter((l) => /pull[ -]?downs?\b|pull[ -]?ups?\b|chin[ -]?ups?\b/.test(name(l)))
  const row = blocks.some((b) => b.move === 'row') ? lifts.find((l) => /\brows?\b/.test(name(l)) && !/upright/.test(name(l))) : undefined
  return row ? [...out, row] : out
}
