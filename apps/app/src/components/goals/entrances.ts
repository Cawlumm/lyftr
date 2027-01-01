// What the ways into the goal plans show: Home, the pop-up, Train and an exercise's page. Every rule
// about who sees what, and when it stops, is here; the screens only draw the answer.
import { standsAt } from '@lyftr/shared/src/pro/goals/moves'
import { addDays, daysBetween, type Exercise, type WorkoutExercise } from '@lyftr/shared'
import { BENCH, canDo, DIP_BARS, englishName, PULL_UP_BAR } from '@lyftr/shared/src/pro/gear'
import type { GoalState, Next } from '@lyftr/shared/src/pro/goals/next'
import { PLANS, type Goal } from '@lyftr/shared/src/pro/goals/plans'
import type { Answer } from '@lyftr/shared/src/pro/goals/start'
import type { Trained } from '@lyftr/shared/src/pro/types'

/** Days the invitation is seen without a tap before it ends. */
export const SEEN_DAYS = 10
/** How long Home keeps saying that the free week is over, or that the goal is reached. */
export const SAID_DAYS = 7
/** The pop-up comes after this finished workout, or a later one. */
export const POPUP_AFTER = 3

/** What was shown and put away, per account. Days are the person's own. */
export interface Entry {
  /** The one pop-up was shown: it counts then, whatever comes of it. */
  popup?: string
  /** It once stood back for another question; it does not twice. */
  waited?: true
  /** The goal plans were opened, from anywhere. */
  opened?: true
  /** Home's invitation was put away, by its cross or by "Not now". */
  away?: true
  /** The days the invitation was seen since the last tap. */
  seen?: string[]
  /** "Rest today instead" was pressed this day. */
  rested?: string
  /** The day Home first said the free week is over, and its cross. */
  over?: string
  overAway?: true
  /** The day Home first showed this goal reached. */
  reached?: { goal: Goal; day: string }
}

/** What the logged workouts say. What was once logged stays known. */
export interface Facts {
  finished: number
  /** A set of ten or more push-ups on the floor. */
  tenPushups: boolean
  pullup: boolean
  /** A logged exercise that needs a bar. */
  bar: boolean
  /** Heavy presses or a few dips: push-ups on a counter are nothing for them. */
  presses?: boolean
}

// 40 kg, for five or more.
const PRESSED_LBS = 88
const PRESS = /bench press|chest press/

export const NO_FACTS: Facts = { finished: 0, tenPushups: false, pullup: false, bar: false }

const PUSHUP = /^push-?ups?$/
const PULLUP = /^pull-?ups?$/

const needsBar = (e: Exercise) => {
  const others = [e.equipment, BENCH, DIP_BARS]
  return !canDo(e, undefined, others) && canDo(e, undefined, [...others, PULL_UP_BAR])
}

export function factsOf(workouts: readonly Trained[], before: Facts | null, isFloorMove?: (e: WorkoutExercise) => 'floor_pushup' | 'pullup' | undefined): Facts {
  const facts = { ...(before ?? NO_FACTS), finished: new Set(workouts.map((w) => Date.parse(w.started_at))).size }
  for (const e of workouts.flatMap((w) => w.exercises ?? [])) {
    if (!e.exercise) continue
    const name = englishName(e.exercise as Exercise)
    const mine = isFloorMove?.(e)
    const reps = Math.max(0, ...(e.sets ?? []).filter((s) => !s.is_warmup).map((s) => s.reps ?? 0))
    if ((mine === 'floor_pushup' || PUSHUP.test(name)) && reps >= 10) facts.tenPushups = true
    if ((mine === 'pullup' || PULLUP.test(name)) && reps >= 1) facts.pullup = true
    const working = (e.sets ?? []).filter((s) => !s.is_warmup)
    if (PRESS.test(name) && working.some((s) => (s.weight ?? 0) >= PRESSED_LBS && (s.reps ?? 0) >= 5)) facts.presses = true
    if (/\bdips?\b/.test(name) && reps >= 5) facts.presses = true
    if ((e.sets ?? []).length > 0 && needsBar(e.exercise as Exercise)) facts.bar = true
  }
  return facts
}

// The onboarding answers hold no bar of their own: a machine or a cable means a gym, which has one.
const BAR_ANSWERS = [PULL_UP_BAR, 'machine', 'cable']

/** The goal offered outside Train, if any. */
export function offered(facts: Facts, equipment: readonly string[] = []): Goal | null {
  if (facts.tenPushups && facts.pullup) return null
  const bar = facts.bar || equipment.some((e) => BAR_ANSWERS.includes(e))
  if (bar && (facts.tenPushups || facts.presses)) return facts.pullup ? null : 'pullup'
  return facts.presses ? null : 'pushups'
}

// The catalogue's moves that stand on a climb.
const CLIMB: Record<Goal, RegExp> = {
  pushups: /^(push-?ups?|push-up wide|incline push-up( (medium|wide|close-grip|reverse grip))?)$/,
  pullup: /^(pull-?ups?|inverted row|scapular pull-up)$/,
}

export function climbOf(exercise: Exercise): Goal | null {
  if (exercise.is_custom) return null
  const name = englishName(exercise)
  return CLIMB.pushups.test(name) ? 'pushups' : CLIMB.pullup.test(name) ? 'pullup' : null
}

export interface Standing {
  current: Goal | null
  states: Partial<Record<Goal, GoalState>>
}

/** Somebody who has a goal is invited to nothing. */
export const hasGoal = ({ current, states }: Standing) => current !== null || Object.keys(states).length > 0

/** The plate they stand on; one past the last once the goal is reached. */
export function stepNow(state: GoalState, next: Next): number {
  if (next.kind === 'reached') return PLANS[state.goal].length + 1
  if (next.kind === 'session') return next.step
  return standsAt(state).step
}

export type HomeEntrance =
  | { kind: 'invite'; goal: Goal; priced: boolean }
  /** A session is due today. `takeover`: the plan rests, so the goal has Home's one button. */
  | { kind: 'due'; goal: Goal; step: number; takeover: boolean }
  /** `from`: the next day a session is due, where it is a later one. */
  | { kind: 'rest'; goal: Goal; step: number; from?: string }
  | { kind: 'over'; goal: Goal; step: number }
  | { kind: 'reached'; goal: Goal }

export interface Asked {
  /** The try page's switch. */
  shown: boolean
  today: string
  entry: Entry
  standing: Standing
  facts: Facts | null
  equipment?: readonly string[]
  /** A workout is running. */
  running: boolean
  access: { shop: boolean; pro: boolean | null }
}

export interface HomeAsked extends Asked {
  next: Next | undefined
  /** The plan rests today. */
  dayOff: boolean
  /** Home already shows something extra: the year review, the week's note or the backup reminder. */
  busy: boolean
  /** The Pro page came by itself today: Home asks for nothing of Pro until tomorrow. */
  proToday: boolean
}

/** Whoever has Pro, and wherever it is not sold, reads no price words. */
export const priced = (access: Asked['access']) => access.shop && access.pro !== true

const within = (since: string | undefined, today: string) => !since || daysBetween(since, today) < SAID_DAYS

export function homeEntrance(a: HomeAsked): HomeEntrance | null {
  const { shown, today, entry, standing, next, running } = a
  if (!shown || running) return null

  if (hasGoal(standing)) {
    const goal = standing.current
    const state = goal ? standing.states[goal] : undefined
    if (!goal || !state || !next) return null
    const step = Math.min(stepNow(state, next), PLANS[goal].length)
    if (next.kind === 'reached') return within(entry.reached?.goal === goal ? entry.reached.day : undefined, today) ? { kind: 'reached', goal } : null
    if (next.kind !== 'session') return { kind: 'rest', goal, step }
    if (!next.free.open && a.access.pro === false) return !a.proToday && !entry.overAway && within(entry.over, today) ? { kind: 'over', goal, step } : null
    if (next.due === 'due' && entry.rested !== today) return { kind: 'due', goal, step, takeover: a.dayOff }
    const from = next.due === 'wait' && next.from && next.from > today ? next.from : entry.rested === today ? addDays(today, 1) : undefined
    return { kind: 'rest', goal, step, ...(from && { from }) }
  }

  if (a.busy || a.proToday || entry.away || !a.facts || a.facts.finished < 1) return null
  const seen = entry.seen ?? []
  if (seen.length >= SEEN_DAYS && !seen.includes(today)) return null
  const goal = offered(a.facts, a.equipment)
  return goal && { kind: 'invite', goal, priced: priced(a.access) }
}

/** What Home having drawn this is worth remembering; nothing where it is already known. */
export function drawn(entry: Entry, view: HomeEntrance, today: string): Partial<Entry> | null {
  if (view.kind === 'invite') return entry.seen?.includes(today) ? null : { seen: [...(entry.seen ?? []), today].slice(-SEEN_DAYS) }
  if (view.kind === 'over') return entry.over ? null : { over: today }
  if (view.kind === 'reached') return entry.reached?.goal === view.goal ? null : { reached: { goal: view.goal, day: today } }
  return null
}

export interface PopupAsked extends Asked {
  /** The workout just finished was stopped before its end. */
  stopped: boolean
  /** Something else asks in this sitting. */
  otherAsks: boolean
  /** A question that can come back workout after workout: the year review, a plan's weights to check. */
  again?: boolean
  /** The questions before a goal were begun. */
  intro: boolean
}

export function popupDue(a: PopupAsked): boolean {
  const { entry, facts } = a
  if (!a.shown || a.running || a.stopped || a.otherAsks) return false
  if (entry.popup || entry.opened || entry.away || a.intro || hasGoal(a.standing)) return false
  if (!facts || facts.finished < POPUP_AFTER) return false
  // The question is about push-ups.
  return offered(facts, a.equipment) === 'pushups'
}

/** 'wait': it would come now and stands back, once. */
export function popupTurn(a: PopupAsked): 'now' | 'wait' | 'no' {
  if (!popupDue(a)) return 'no'
  return a.again && !a.entry.waited ? 'wait' : 'now'
}

export const POPUP_ANSWERS = ['none', 'few', 'five', 'ten'] as const

/** The start test's own answer for each. It only picks where the tries begin (`startTest`), so "10 or
 *  more", which the test does not ask about, begins where "5 or more" does. */
export const FIRST_ANSWER: Record<(typeof POPUP_ANSWERS)[number], Answer> = { none: 'not_yet', few: 'a_few', five: 'five_or_more', ten: 'five_or_more' }

/** The goal an exercise's page leads into, while there is no goal and the move is still needed. */
export function exerciseEntrance(a: Pick<Asked, 'shown' | 'standing' | 'facts' | 'equipment'>, exercise: Exercise): Goal | null {
  const goal = climbOf(exercise)
  if (!a.shown || !goal || hasGoal(a.standing)) return null
  const facts = a.facts ?? NO_FACTS
  if (goal === 'pushups' && facts.tenPushups) return null
  return offered(facts, a.equipment) === goal ? goal : null
}
