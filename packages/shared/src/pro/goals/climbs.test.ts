// Somebody who meets every target, however unevenly they train and whatever else they do with the
// app, must get to the end of the plan.

import { addDays } from '../../utils/dateUtils'
import { answered, lift, moveOf, on, Person } from './fixtures'
import { TIMED, type Goal } from './plans'
import { jumpsFor, nextFor, practiceFor, type Block } from './next'

interface Way {
  /** A try for a later plate, failed, before every session that may have one. */
  tries?: boolean
  /** Minutes further east after every third session. */
  east?: number
  /** Every session planned light goes badly: a few reps, a few seconds. */
  weak?: boolean
}

const exercisesOf = (blocks: readonly Block[]) => blocks.map((b) => lift(b.move,
  b.sets.map((s) => (TIMED.includes(b.move) ? { seconds: s.seconds } : { reps: s.reps, seconds: s.seconds }))))

/** One goal trained with every target met: `day` is the next day they mean to. */
function climber(goal: Goal, gaps: readonly number[], way: Way = {}, start = 1) {
  const p = new Person(goal, start)
  p.state.row = true
  let day = 0
  let sessions = 0
  let offset = -600
  const stepped: number[] = []
  const said: string[] = []
  let weakLast = false
  /** Trains on `today` if the rules let them; 'reached' once the plan is done. */
  const visit = (others: Person[] = []): 'reached' | 'trained' | 'waited' => {
    const today = on(day)
    const now = new Date(Date.parse(`${today}T17:00:00Z`) - offset * 60_000).toISOString()
    const input = () => ({ state: p.state, workouts: p.workouts, today, now, tz_offset_minutes: offset, moveOf, others: others.map((o) => o.state) })
    let next = nextFor(input())
    if (next.kind === 'reached') return 'reached'
    if (next.kind !== 'session') throw new Error(`${next.kind} on day ${day}`)
    if (next.due === 'wait') { day++; return 'waited' }
    const up = next.suggestions.find((s) => s.code === 'move_up')
    if (up) p.state.moves.push({ at: now, day: today, to: up.to! })
    const jumps = way.tries ? jumpsFor(input()) : []
    if (jumps.length) (p.state.tries ??= []).push({ at: now, day: today, to: jumps[0].step, ok: false })
    next = nextFor(input())
    if (next.kind !== 'session') throw new Error(next.kind)
    if (next.move) throw new Error(`sent back on day ${day}`)
    stepped.push(next.step)
    said.splice(0, said.length, ...next.suggestions.map((s) => s.code))
    const bad = !!way.weak && next.why.includes('break')
    const exercises = exercisesOf(bad ? next.blocks.map((b) => ({ ...b, sets: b.sets.map((s) => (s.reps === undefined
      ? { seconds: Math.min(3, s.seconds!) } : { reps: Math.min(2, s.reps), seconds: s.seconds })) })) : next.blocks)
    // Nothing is offered on the strength of what came before such a session.
    if (weakLast) expect(up).toBeUndefined()
    weakLast = bad
    const w = p.log(today, next.step, exercises, answered(exercises))
    w.started_at = now
    w.tz_offset_minutes = offset
    p.state.sessions![p.state.sessions!.length - 1].started_at = now
    sessions++
    if (way.east && sessions % 3 === 0) offset = offset + way.east > 840 ? -600 : offset + way.east
    day += gaps[sessions % gaps.length]
    return 'trained'
  }
  return { p, visit, stepped, said, get day() { return day }, set day(d: number) { day = d } }
}

const GAPS = [[10, 4], [12, 5], [14, 7], [3, 3, 11]]

const toTheEnd = (c: ReturnType<typeof climber>, others: Person[] = []) => {
  for (let i = 0; i < 300; i++) if (c.visit(others) === 'reached') return
  throw new Error(`still at step ${c.stepped[c.stepped.length - 1]} after ${c.stepped.length} sessions`)
}

// One place where meeting every target is not enough, and it is a safety rule, not a slip: after ten
// days without lowerings they start again at 2 x 2. Whoever trains with such gaps in their rhythm
// never gets to the 3 x 3 at 5 s that step 4 of the pull-up asks for.
const heldAtLowerings = (c: ReturnType<typeof climber>) => {
  const told: number[] = []
  for (let i = 0; i < 100; i++) {
    expect(c.visit()).not.toBe('reached')
    if (c.stepped[c.stepped.length - 1] === 4 && c.said.includes('needs_closer')) told.push(i)
  }
  expect(c.stepped[c.stepped.length - 1]).toBe(4)
  // And they are told, again and again, not once long ago.
  expect(told.filter((i) => i >= 90).length).toBeGreaterThan(0)
}

const WAYS: [string, Way][] = [['gets there', {}], ['with a try before each session', { tries: true }], ['flying east again and again', { east: 540 }]]

describe.each(GAPS.map((g) => [g.join('/'), g] as const))('gaps %s, every target met', (_, gaps) => {
  test.each(WAYS)('push-ups: %s', (_w, way) => toTheEnd(climber('pushups', gaps, way)))
  test.each(WAYS)('pull-up up to the lowerings: %s', (_w, way) => heldAtLowerings(climber('pullup', gaps, way)))
  test.each(WAYS)('pull-up past the lowerings: %s', (_w, way) => toTheEnd(climber('pullup', gaps, way, 5)))

  test.each([['pushups', 1], ['pullup', 5]] as const)('%s: every light session weak', (goal, start) => toTheEnd(climber(goal, gaps, { weak: true }, start)))

  test.each([['met', {}], ['light sessions weak', { weak: true }]] as [string, Way][])('two goals at once, %s', (_w, way) => {
    const push = climber('pushups', gaps, way)
    const pull = climber('pullup', gaps, way, 5)
    pull.day = 1
    const open = new Set([push, pull])
    for (let i = 0; i < 600 && open.size; i++) {
      const c = [...open].sort((a, b) => a.day - b.day)[0]
      const other = c === push ? pull : push
      // The other goal's workouts are on the same phone.
      c.p.workouts.push(...other.p.workouts.filter((w) => !c.p.workouts.includes(w)))
      if (c.visit([other.p]) === 'reached') open.delete(c)
    }
    expect(open.size).toBe(0)
  })

  test.each([['pushups', 1], ['pullup', 5]] as const)('%s: practice after the goal stays open and whole', (goal, start) => {
    const c = climber(goal, gaps, {}, start)
    toTheEnd(c)
    const { p } = c
    let day = c.day
    const short: number[] = []
    for (let i = 0; i < 40; i++) {
      const s = practiceFor({ state: p.state, workouts: p.workouts, today: on(day), moveOf }, 3)
      expect(s).not.toBeNull()
      if (i > 4 && s!.blocks.some((b) => b.move !== 'lowering' && b.sets.length < 2)) short.push(day)
      p.log(on(day), 3, exercisesOf(s!.blocks))
      p.state.sessions![p.state.sessions!.length - 1].practice = true
      day += gaps[i % gaps.length]
    }
    expect(short).toEqual([])
    expect(practiceFor({ state: p.state, workouts: p.workouts, today: addDays(on(day), 400), moveOf }, 3)).not.toBeNull()
  })
})

test.each((['pushups', 'pullup'] as Goal[]).flatMap((g) => [[g, '3/4', [3, 4]], [g, '7', [7]], [g, '3/9', [3, 9]]] as const))(
  '%s, gaps %s, a try before each session and flying east, from the start to the end',
  (goal, _, gaps) => toTheEnd(climber(goal, gaps, { tries: true, east: 540 })),
)
