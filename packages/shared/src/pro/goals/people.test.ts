// The ten people of the first review, walked through many weeks.

import { brief, lift, on, Person, workout } from './fixtures'
import type { Goal, Move } from './plans'
import { startTest, type Answer } from './start'

interface Body {
  /** Days of the week they are free for the goal. */
  days: number[]
  /** Repetitions or seconds they can do of a move on this day of the walk. */
  max: (move: Move, day: number, done: number) => number
}

const PUSH_COST: Partial<Record<Move, number>> = {
  wall_pushup: 0.4, counter_pushup: 0.6, sofa_pushup: 0.75, bench_pushup: 0.9, low_step_pushup: 1.1, floor_pushup: 2,
}
const pushes = (strength: number, gain: number) => (move: Move, _: number, done: number) =>
  Math.floor((strength + gain * done) / PUSH_COST[move]!)

/** Trains when due, takes every step up offered, and a new start test by repeating the step. */
function walk(p: Person, body: Body, from: number, to: number) {
  let done = p.state.sessions!.length
  const log: string[] = []
  for (let d = from; d < to; d++) {
    if (!body.days.includes(d % 7)) continue
    let next = p.look(on(d))
    if (next.kind === 'reached') break
    if (next.kind === 'start_test') {
      p.move(on(d), p.state.moves[p.state.moves.length - 1]?.to ?? p.state.start, 8)
      next = p.look(on(d))
    }
    if (next.kind !== 'session' || next.due !== 'due') continue
    const up = next.suggestions.find((s) => s.code === 'move_up' || s.code === 'early_test')
    if (up) p.move(on(d), up.to!, 8)
    const done_ = p.train(on(d), (move, asked) => Math.max(0, Math.min(asked, body.max(move, d, done))))
    log.push(`${d}:${done_.step} ${brief(done_.blocks)}`)
    done++
  }
  return log
}

const step = (p: Person, day: number) => {
  const next = p.look(on(day))
  return next.kind === 'session' ? next.step : next.kind
}
const starts = (goal: Goal, answers: Answer[]) => {
  const s = startTest(goal, answers)
  if (!s.done || !('step' in s)) throw new Error('no step')
  return new Person(goal, s.step)
}

test('62 with high blood pressure: a slow, unhurried climb', () => {
  const p = starts('pushups', ['not_yet', 'yes', 'no'])
  walk(p, { days: [0, 3], max: pushes(3, 0.15) }, 0, 7 * 40)
  // The doctor question is the screen's; the rules never ask for more than one over last time.
  expect(step(p, 7 * 40)).toBeGreaterThanOrEqual(3)
})

test('110 kg beginner: stuck at the wall, told about it, never pushed up', () => {
  const p = starts('pushups', ['not_yet', 'no'])
  walk(p, { days: [0, 3], max: () => 7 }, 0, 7 * 12)
  const next = p.look(on(7 * 12))
  expect(next).toMatchObject({ kind: 'session', step: 1, suggestions: [{ code: 'new_start_test' }] })
})

test('strong, never did push-ups: from the floor to ten', () => {
  const p = starts('pushups', ['not_yet', ...Array<Answer>(6).fill('yes')])
  walk(p, { days: [0, 3], max: (m, _, n) => (m === 'floor_pushup' ? 6 + Math.floor(n / 2) : 30) }, 0, 7 * 20)
  expect(step(p, 7 * 20)).toBe('reached')
})

test('a bar at home, no bench and no row: the pull-up goes on without rows', () => {
  const p = starts('pullup', ['no', 12])
  p.state.row = false
  walk(p, { days: [0, 3], max: (m, _, n) => (m === 'row' || m === 'scap_pull' ? (m === 'row' ? 0 : 8) : m === 'pullup' ? (n > 60 ? 1 : 0) : m.includes('hang') ? 12 + n * 2 : 5 + n) }, 0, 7 * 60)
  expect(step(p, 7 * 60)).toBe('reached')
})

test('trains five days with presses on three: the goal still finds its days', () => {
  const p = starts('pushups', ['not_yet', 'yes', 'no'])
  const log: string[] = []
  for (let day = 0; day < 56; day++) {
    const d = day % 7
    const press = d === 0 || d === 3
    if (![2, 6].includes(d)) p.workouts.push(workout(on(day), [lift('Lift', [8, 8, 8], press ? 'chest' : 'quadriceps')], 7))
    log.push(...walk(p, { days: [0, 1, 2, 3, 4, 5, 6], max: pushes(5, 0.5) }, day, day + 1))
  }
  expect(log).toHaveLength(16)
  for (const line of log) expect([2, 5, 6]).toContain(Number(line.split(':')[0]) % 7)
})

test('five weeks away: one step back, one set fewer, then on', () => {
  const p = starts('pushups', ['not_yet', 'yes', 'yes', 'yes', 'no'])
  walk(p, { days: [0, 3], max: pushes(8, 0.5) }, 0, 28)
  const before = step(p, 28) as number
  expect(p.look(on(62))).toMatchObject({ step: before - 1, move: { to: before - 1 }, why: ['break'] })
  walk(p, { days: [0, 3], max: pushes(8, 0.5) }, 63, 120)
  expect(step(p, 120)).toBeGreaterThanOrEqual(before)
})

test('sloppy logger: sets left unticked pass nothing', () => {
  const p = new Person('pushups', 1)
  for (let i = 0; i < 7; i++) p.log(on(i * 4), 1, [lift('wall_pushup', [12, 12])])
  const next = p.look(on(28))
  expect(next).toMatchObject({ step: 1, passes: 0 })
  expect(next.kind === 'session' && next.suggestions.map((s) => s.code)).toEqual(['new_start_test'])
})

test('passes everything: no longer than two sessions on a step they find easy', () => {
  const p = starts('pushups', ['not_yet', 'yes', 'no'])
  for (let d = 0; d < 60; d += 4) {
    const next = p.look(on(d))
    if (next.kind !== 'session') break
    const up = next.suggestions.find((s) => s.to)
    if (up) p.move(on(d), up.to!, 8)
    const now = p.look(on(d))
    if (now.kind !== 'session') break
    // Sets already far past the top, with plenty left.
    p.log(on(d), now.step, now.blocks.map((b) => lift(b.move, b.sets.map(() => ({ reps: 12, rpe: 5 })))))
  }
  expect(p.state.moves.map((m) => m.to)).toEqual([2, 3, 4, 5, 6, 7])
  expect(p.state.sessions!.filter((s) => s.step <= 4)).toHaveLength(4)
})

test('stuck two months: asked about pain only when falling, offered a way out', () => {
  const p = starts('pushups', ['not_yet', 'yes', 'yes', 'no'])
  const seen = new Set<string>()
  for (let d = 0; d < 63; d += 4) {
    const next = p.look(on(d))
    if (next.kind === 'session') next.suggestions.forEach((s) => seen.add(s.code))
    p.train(on(d), (_, n) => Math.min(n, 8))
  }
  expect([...seen]).toEqual(['half_step'])
})

test('a year off and eager: a new start test, and two light sessions', () => {
  const p = starts('pullup', ['no', 30, 8])
  p.train(on(0))
  expect(p.look(on(365))).toMatchObject({ kind: 'start_test' })
  p.move(on(365), 4, 8)
  expect(p.look(on(365))).toMatchObject({ step: 4, why: ['long_break', 'lowerings_again'] })
  const first = p.train(on(365))
  expect(brief(first.blocks)).toBe('lowering 2@3s 2@3s | row 8 8')
  const second = p.train(on(369))
  expect(second.why).toEqual(['long_break'])
  expect(second.blocks[1].sets).toHaveLength(2)
})
