// The shapes of the plan that adapts. Pure data: nothing here reads a clock, storage or the
// network. Weights are stored pounds everywhere; units and plates matter only when rounding.
// Not exported from the package index: the start bundle must not carry this folder.

import type { Program, ProgramDay, ProgramExercise, UserSettings, Workout } from '../types'

/** What names a row on every phone of an account: its uid. A row's number (`id`) is one phone's own
 *  and stands in only where there is no uid yet. Whatever is saved (`Ahead`) is read through this. */
export type Key = string
type Row = { id?: number; uid?: string }
export const keyOf = (row: object): Key => (row as Row).uid ?? String((row as Row).id ?? 0)
/** A program lift: its row and the exercise on it, so that a swapped exercise is another lift. */
export const liftKey = (lift: Pick<ProgramExercise, 'id' | 'exercise_id'> & { exercise?: object }): Key =>
  `${keyOf(lift)}:${(lift.exercise as Row | undefined)?.uid ?? lift.exercise_id}`

/** A lift's target in the program as the rules last saw it. `reps` are seconds for a hold. */
export interface Target {
  weight: number
  reps: number
  /** The day the person was seen to have changed it: what was done before says nothing since. */
  from?: string
}

export interface Run {
  /** YYYY-MM-DD the run was started. */
  began: string
  weeks: 6 | 8
  /** False when the person turned the easier week off. */
  easier: boolean
  /** By liftKey. */
  targets: Record<Key, Target>
}

export type ReasonCode =
  // What the lift's own past says. 'eased_missed': a lighter workout after a break was not done.
  | 'more_reps' | 'more_seconds' | 'weight_up' | 'same_again' | 'followed_down' | 'by_hand' | 'eased_missed'
  // What the week says.
  | 'back' | 'not_done_lately' | 'easier'
  // What a wish did.
  | 'swapped' | 'missing' | 'capped' | 'sets_cut' | 'paired' | 'dropped' | 'waits'
  // 'second': a heavier leg lift comes before it. 'start_light': no weight is known, or none that still counts.
  | 'second' | 'start_light'

export interface Values {
  weight?: number
  /** Seconds for a hold. */
  reps?: number
  sets?: number
  exercise_id?: number
}

/** Why one lift of a day is as it is. No words here: a screen says it through `t()`. */
export interface Reason {
  code: ReasonCode
  lift: Key
  exercise_id: number
  from?: Values
  to?: Values
  /** Days away, or since the lift was last done. */
  days?: number
  /** First or second week back. */
  week?: 1 | 2
}

export type AheadDay = ProgramDay & { uid?: string; why?: Reason[] }

export type WishKind = 'place' | 'days' | 'time'

/** What was asked of a week (different.ts). */
export interface Wish {
  /** What there is at the other place: equipment slugs, and `bench`, `pull-up-bar`, `dip-bars` and
   *  `rack` where they are there. The body is always there. */
  place?: string[]
  /** The heaviest there is of an equipment there, in stored pounds. */
  upTo?: Record<string, number>
  /** How many workouts this week. */
  days?: number
  /** Minutes a workout may take. */
  minutes?: number
}

export type ChangedLift = ProgramExercise & {
  uid?: string
  /** The heaviest weight there is at the other place: nothing may be filled in above it. */
  most?: number
  /** The plan's weight is more than there is, so what is done of it says nothing about the plan. */
  capped?: true
  /** The weight is left empty: what was lifted before the day's `began` is not filled in. */
  light?: true
  /** liftKey of the plan's lift this one is put in for at another place. */
  standsFor?: Key
}

export interface ChangedDay extends ProgramDay {
  uid?: string
  exercises: ChangedLift[]
  /** The program days this workout stands for; its own row is the last of them. */
  covers: Key[]
  /** Lifts nothing could be found for at the other place. */
  missing?: { exercise_id: number; muscle: string }[]
  /** What the day is expected to take, when less time was asked for. */
  minutes?: number
  why: Reason[]
  /** False when the day holds a lift nothing was found for, or takes longer than asked. */
  met: boolean
  /** False when nothing is left to do: no Start on this day. */
  startable: boolean
  /** Days put together: done once, and then the plan goes on. Any other changed day holds every time. */
  once?: true
  /** Made of fewer days, and every lift is from the day it is saved as. */
  own?: true
}

export interface Change {
  /** What it is kept under, once it is. */
  uid?: string
  /** First and last day the change holds, both YYYY-MM-DD. */
  from: string
  to: string
  kind: WishKind[]
  days: ChangedDay[]
  /** What was asked, so that a second wish in the same week adds to it. */
  wish?: Wish
  /** The moment it was agreed to. */
  at?: string
  /** The Monday of the week it was agreed for: what the free ones are counted by. */
  counted?: string
  /** With fewer days asked, or in a week back: the days trained that week in all, the ones before included. */
  week_days?: number
  /** The day it was undone or another took its place. */
  ended?: string
  /** A week back after a break: which of them, from 0. They began on `began`. `lifts`: only some of the
   *  plan's lifts were left out, and `away` is the longest of those. */
  back?: { away: number; since?: string; week: number; began: string; lifts?: true }
  /** A week back that comes when its turn does (week.ts dated). Until then its dates say nothing. */
  step?: true
  /** What stands once the weeks back are done, for as long as it is not undone: the plan without the
   *  weights from more than a year ago. */
  stays?: true
  /** The easier weeks are done: the days of the last one with less weight. A lift that was not done at that
   *  weight stays there (week.ts heldBack). Worked out by `dated`, never kept. */
  hold?: ChangedDay[]
}

/** The changed weeks as the phone's own data holds them. */
export interface ChangesHeld {
  /** Every change of a program, by the program's number, oldest first. */
  programs: Record<number, Change[]>
  /** The Mondays of the weeks one was agreed for, those of deleted programs too. */
  counted: string[]
}

export interface Ahead {
  v: 1
  run: Run | null
  change: Change | null
  /** Changes that are over or were undone. What was trained under them is read by them. */
  past?: Change[]
}

/** A finished workout, with the plan it was done under when it was. */
export type Trained = Pick<Workout, 'started_at' | 'tz_offset_minutes' | 'exercises'> & {
  duration?: number
  program_id?: number | null
  program_day_id?: number | null
}

export type Gear = Pick<UserSettings, 'weight_unit'> & Partial<Pick<UserSettings, 'plates_lbs' | 'plates_kg'>>

export type WeekKind =
  | 'plan'    // no run: the program as it is
  | 'normal'
  | 'easier'
  | 'back'    // coming back after a break
  | 'over'    // the run is done

/** A lower target on offer after three misses. The person takes it or leaves it. */
export interface LowerOffer {
  key: Key
  exercise_id: number
  weight: number
  reps: number
}

export interface Week {
  /** Week of the run, from 1; 0 without a run. */
  n: number
  of: number
  kind: WeekKind
  days: AheadDay[]
  /** The id, among `days`, of the day that is due; null for a rest day or a plan with none. */
  due: number | null
  /** Days away, when `kind` is 'back'. */
  away?: number
  /** Ten weeks or more away since the run began: offer to start a new one. */
  newRun?: boolean
  /** The easier week was due and is left out after time away. */
  calledOff?: boolean
  /** True for a week that depends on the weeks before it going as planned. */
  forecast: boolean
  lower: LowerOffer[]
}

export type { Program, ProgramDay, ProgramExercise }
