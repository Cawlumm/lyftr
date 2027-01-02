// A made-up person who does what the goal rules ask, for the tests of this folder.

import type { WorkoutExercise } from '../../types'
import { addDays } from '../../utils/dateUtils'
import type { Trained } from '../types'
import { TIMED, type Goal, type Move } from './plans'
import { nextFor, type Block, type Confirmed, type GoalState, type Next } from './next'

export const MONDAY = '2026-03-02'
export const on = (days: number): string => addDays(MONDAY, days)

export const moveOf = (e: WorkoutExercise): Move | undefined => (e.exercise?.name || undefined) as Move | undefined

export type Row = number | { reps?: number; seconds?: number; rpe?: number }

export const lift = (move: Move | string, rows: Row[], muscle = 'other'): WorkoutExercise => ({
  exercise_id: 1,
  exercise: { id: 1, name: move, muscle_group: muscle } as WorkoutExercise['exercise'],
  sets: rows.map((r, i) => {
    const v = typeof r === 'number' ? { [TIMED.includes(move as Move) ? 'seconds' : 'reps']: r } : r
    return { set_number: i + 1, reps: v.reps ?? 0, weight: 0, ...(v.seconds && { duration: v.seconds }), ...(v.rpe && { rpe: v.rpe }) }
  }),
})

export const workout = (day: string, exercises: WorkoutExercise[], hour = 17, offset = 0): Trained =>
  ({ started_at: `${day}T${String(hour).padStart(2, '0')}:00:00Z`, tz_offset_minutes: offset, exercises })

/** Every set of a workout, answered on the goal screen. */
export const answered = (exercises: readonly WorkoutExercise[]): Confirmed[] => exercises.flatMap((e) => e.sets.map((x) => {
  const move = moveOf(e)!
  return TIMED.includes(move) ? { move, seconds: x.duration } : { move, reps: x.reps, ...(x.duration && { seconds: x.duration }) }
}))

/** What each move asked, as a screen keeps it with the session. */
export const askedOf = (blocks: readonly Block[]): Partial<Record<Move, number[]>> =>
  Object.fromEntries(blocks.map((b) => [b.move, b.sets.map((s) => (TIMED.includes(b.move) ? s.seconds : s.reps)!)]))

export class Person {
  state: GoalState
  workouts: Trained[] = []

  constructor(goal: Goal, start: number) {
    this.state = { goal, began: MONDAY, start, moves: [], sessions: [] }
  }

  look(day: string, others: readonly GoalState[] = []): Next {
    return nextFor({ state: this.state, workouts: this.workouts, today: day, moveOf, others })
  }

  move(day: string, to: number, hour = 18): void {
    this.state.moves.push({ at: `${day}T${String(hour).padStart(2, '0')}:00:00Z`, day, to })
  }

  /** Logs what was done as a goal session at a step, every set answered for unless told otherwise. */
  log(day: string, step: number, exercises: WorkoutExercise[], confirmed = answered(exercises), more: Partial<NonNullable<GoalState['sessions']>[number]> = {}): Trained {
    const w = workout(day, exercises)
    this.workouts.push(w)
    this.state.sessions!.push({ started_at: w.started_at, step, confirmed, ...more })
    return w
  }

  /** Does today's session: every target met, unless `can` caps what the body gives. */
  train(day: string, can: (move: Move, asked: number) => number = (_, n) => n, rpe?: number) {
    let next = this.look(day)
    if (next.kind === 'session' && next.move) {
      // Recorded as the session starts: what is trained is what is planned with it recorded.
      this.state.moves.push({ at: `${day}T17:00:00Z`, day, to: next.move.to })
      next = this.look(day)
    }
    if (next.kind !== 'session') throw new Error(`no session on ${day}: ${next.kind}`)
    const done = next.blocks.map((b: Block) => lift(b.move, b.sets.map((s) => {
      const timed = TIMED.includes(b.move)
      const got = can(b.move, (timed ? s.seconds : s.reps)!)
      return timed ? { seconds: got, rpe } : { reps: got, seconds: s.seconds, rpe }
    })))
    this.log(day, next.step, done, answered(done), { asked: askedOf(next.blocks) })
    return next
  }

  /** Today's session left with this much done. */
  leave(day: string, exercises: WorkoutExercise[]): void {
    const next = this.look(day)
    if (next.kind !== 'session') throw new Error(next.kind)
    this.log(day, next.step, exercises, answered(exercises), { asked: askedOf(next.blocks) })
  }

  /** Today's session on the knees: every target met. */
  kneel(day: string): void {
    const next = this.look(day)
    if (next.kind !== 'session') throw new Error(next.kind)
    const knees = next.blocks[0].knees!
    const done = [lift('knee_pushup', knees)]
    this.log(day, next.step, done, answered(done), { asked: { knee_pushup: [...knees] } })
  }
}

export const brief = (blocks: readonly Block[]): string => blocks
  .map((b) => `${b.move} ${b.sets.map((s) => (s.reps === undefined ? `${s.seconds}s` : s.seconds ? `${s.reps}@${s.seconds}s` : s.reps)
    + (s.decides ? '!' : '')).join(' ')}`)
  .join(' | ')
