// The second review's findings, each with its own input, and the rules it could break unseen.

import { realCatalog } from '../fixtures'
import { answered, brief, lift, moveOf, on, Person, workout, type Row } from './fixtures'
import type { Move } from './plans'
import { isDeciding, jumpsFor, leaveOut, nextFor, practiceFor, type Next } from './next'
import { startTest } from './start'

type Session = Extract<Next, { kind: 'session' }>
const session = (p: Person, day: number): Session => {
  const next = p.look(on(day))
  if (next.kind !== 'session') throw new Error(next.kind)
  return next
}
const plan = (p: Person, day: number) => brief(session(p, day).blocks)
const codes = (p: Person, day: number) => session(p, day).suggestions.map((s) => s.code)
const sets = (n: number, v: Row) => Array<Row>(n).fill(v)
const lowered = (s: Session) => s.blocks.find((b) => b.move === 'lowering')!.sets.reduce((a, x) => a + x.reps!, 0)

test('1: no safe surface above the counter starts at the counter, not the floor', () => {
  expect(startTest('pushups', ['not_yet', 'yes', 'yes', 'no_surface', 'no_surface', 'no_surface', 'no_surface']))
    .toEqual({ done: true, step: 2 })
})

test.each([5, 6])('2: at step %i, three single lowerings are followed by five at most', (step) => {
  const p = new Person('pullup', step)
  p.log(on(0), step, [lift('lowering', sets(3, { reps: 1, seconds: 6 }))])
  expect(lowered(session(p, 4))).toBeLessThanOrEqual(5)
})

test('2: one lowering last time is followed by three at most', () => {
  const p = new Person('pullup', 4)
  p.log(on(0), 4, [lift('lowering', [{ reps: 1, seconds: 3 }])])
  expect(lowered(session(p, 4))).toBeLessThanOrEqual(3)
})

describe('3: after a long break only later sessions count', () => {
  const twice = (p: Person, day: number, step: number, move: Move, v: Row[], extra: Move[] = []) => {
    for (const d of [day, day + 3]) p.log(on(d), step, [lift(move, v), ...extra.map((m) => lift(m, [1]))])
  }
  test('floor push-ups', () => {
    const p = new Person('pushups', 6)
    p.log(on(0), 6, [lift('floor_pushup', [5, 5, 5])])
    p.move(on(400), 5)
    twice(p, 400, 5, 'low_step_pushup', [12, 12, 12], ['floor_pushup'])
    p.move(on(404), 6)
    expect(plan(p, 406)).toBe('floor_pushup 1 1 1 1 1 | low_step_pushup 6 6 6')
  })
  test('a bench height', () => {
    const p = new Person('pushups', 4)
    p.log(on(0), 4, [lift('bench_pushup', [12, 12, 12])])
    p.move(on(400), 3)
    twice(p, 400, 3, 'sofa_pushup', [12, 12, 12])
    p.move(on(404), 4)
    expect(plan(p, 406)).toBe('bench_pushup 6 6 6')
  })
  test('a top hold', () => {
    const p = new Person('pullup', 3)
    p.log(on(0), 3, [lift('top_hold', [15, 15, 15])])
    p.move(on(400), 2)
    twice(p, 400, 2, 'hang', [30, 20, 20])
    p.move(on(404), 3)
    expect(brief([session(p, 406).blocks[0]])).toBe('top_hold 5s 5s 5s 5s')
  })
})

describe('4: flying west keeps the rest day and the cap', () => {
  // Tuesday 10:00 in Tokyo is Monday 17:00 in Los Angeles an hour later.
  const flown = (p: Person, step: number, move: Move, v: Row[]) => {
    const w = workout(on(1), [lift(move, v)], 1, 540)
    p.workouts.push(w)
    p.state.sessions!.push({ started_at: w.started_at, step })
    return session(p, 0)
  }
  test('rest', () => {
    expect(flown(new Person('pushups', 1), 1, 'wall_pushup', [8, 8, 8])).toMatchObject({ due: 'wait', waits: 'rest' })
  })
  test('the lowering cap', () => {
    const p = new Person('pullup', 4)
    p.log(on(-3), 4, [lift('lowering', sets(2, { reps: 2, seconds: 3 }))])
    expect(flown(p, 4, 'lowering', sets(3, { reps: 2, seconds: 3 }))).toMatchObject({ due: 'wait' })
  })
  test('a hard day', () => {
    const p = new Person('pushups', 1)
    p.workouts.push(workout(on(1), [lift('Press', [8, 8, 8], 'chest')], 1, 540))
    expect(session(p, 0)).toMatchObject({ due: 'wait', waits: 'hard_work' })
  })
})

describe('5: the row is asked, not guessed', () => {
  const two = (row: boolean | undefined, ...first: ReturnType<typeof lift>[]) => {
    const p = new Person('pullup', 2)
    p.state.row = row
    p.log(on(0), 2, [lift('hang', [30, 13, 13]), ...first])
    p.log(on(3), 2, [lift('hang', [30, 15, 15])])
    return p
  }
  test('no place to row: the hang alone passes, whatever was logged once', () => {
    const p = two(false, lift('row', [8, 8, 8]))
    expect(codes(p, 6)).toEqual(['move_up'])
    expect(session(p, 6).blocks.map((b) => b.move)).toEqual(['hang', 'scap_pull', 'assisted_pullup'])
  })
  test('a place to row: the rows are part of the test, logged or not', () => {
    expect(codes(two(true), 6)).toEqual([])
    expect(session(two(true), 6).askRow).toBeUndefined()
  })
  test('not yet answered: asked, and not passed on the hang alone', () => {
    expect(session(two(undefined), 6)).toMatchObject({ askRow: true, suggestions: [] })
    expect(session(new Person('pushups', 1), 0).askRow).toBeUndefined()
  })
})

describe('6: step 6 sees somebody stuck or getting worse', () => {
  test('one floor single for forty sessions while the low step falls', () => {
    const p = new Person('pushups', 5)
    p.move(on(0), 6)
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      p.log(on(i * 3), 6, [lift('floor_pushup', [1]), lift('low_step_pushup', sets(3, Math.max(1, 12 - i)))])
      codes(p, i * 3 + 2).forEach((c) => seen.add(c))
    }
    expect([...seen]).toContain('fewer_sets')
    expect(codes(p, 119)).not.toEqual([])
  })
  test('thirty sessions of twos after going back from step 7', () => {
    const p = new Person('pushups', 6)
    p.move(on(0), 7, 8)
    p.log(on(0), 7, [lift('floor_pushup', [5, 5, 5])])
    p.move(on(1), 6)
    for (let i = 1; i <= 30; i++) p.log(on(i * 3), 6, [lift('floor_pushup', [2, 2, 2])])
    expect(codes(p, 93)).toEqual(['new_start_test'])
  })
})

describe('7: a gap of ten days that comes again is a rhythm', () => {
  test('every ten days, every target met: the step is passed', () => {
    const p = new Person('pushups', 2)
    const seen: string[] = []
    for (let i = 0; i < 12 && !codes(p, i * 10).includes('move_up'); i++) seen.push(plan(p, i * 10)) && p.train(on(i * 10))
    expect(codes(p, seen.length * 10)).toEqual(['move_up'])
    expect(seen.slice(0, 4)).toEqual(['counter_pushup 6 6 6', 'counter_pushup 6 6', 'counter_pushup 7 7 7', 'counter_pushup 8 8 8'])
  })
  test('the first such gap is one set fewer, the second is not', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    expect([plan(p, 12), session(p, 12).why]).toEqual(['wall_pushup 8 8', ['break']])
    p.log(on(12), 1, [lift('wall_pushup', [8, 8])])
    expect([plan(p, 24), session(p, 24).why]).toEqual(['wall_pushup 9 9 9', []])
  })
  test('after three weeks away a ten day gap is light again', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.log(on(30), 1, [lift('wall_pushup', [8, 8])])
    expect(session(p, 42).why).toEqual(['break'])
  })
  test('lowerings that start again say so', () => {
    const p = new Person('pullup', 4)
    p.train(on(0))
    expect(session(p, 12).why).toContain('lowerings_again')
    expect(session(p, 4).why).not.toContain('lowerings_again')
  })
})

test('8: one break costs one step, however often a session is started and dropped', () => {
  const p = new Person('pushups', 5)
  p.log(on(0), 5, [lift('low_step_pushup', [9, 9, 9])])
  for (const d of [21, 31, 41, 51]) {
    const next = session(p, d)
    if (next.move) p.move(on(d), next.move.to, 9)
    expect(session(p, d).step).toBe(4)
  }
})

describe('9: climbing again after a dip is not failure', () => {
  const run = (reps: number[]) => {
    const p = new Person('pushups', 2)
    reps.forEach((n, i) => p.log(on(i * 3), 2, [lift('counter_pushup', sets(3, n))]))
    return p
  }
  test('every session better than the one before', () => {
    expect(codes(run([11, 5, 6, 7, 8, 9, 10]), 21)).toEqual([])
  })
  test('after a lighter week', () => {
    const p = run([11, 10, 9, 8])
    p.log(on(12), 2, [lift('counter_pushup', [8, 8])])
    for (const [day, n] of [[20, 9], [23, 10], [26, 11]]) {
      p.log(on(day), 2, [lift('counter_pushup', sets(3, n))])
      expect(codes(p, day + 2)).toEqual([])
    }
  })
})

test('10: every flat press and push-up of the catalogue is left out, and nothing on a slope', () => {
  const day = realCatalog().map((exercise) => ({ exercise }))
  const left = leaveOut('pushups', [], day, 3).map((l) => l.exercise.name)
  expect(left).toEqual(expect.arrayContaining([
    'Pushups', 'Push-Up Wide', 'Push-Ups - Close Triceps Position', 'Incline Push-Up', 'Floor Press', 'Dumbbell Floor Press',
    'One-Arm Kettlebell Floor Press', 'Barbell Bench Press - Medium Grip', 'Machine Bench Press', 'Cable Chest Press',
  ]))
  for (const name of ['Barbell Incline Bench Press - Medium Grip', 'Decline Dumbbell Bench Press', 'Leverage Incline Chest Press', 'Push Press']) {
    expect(left).not.toContain(name)
  }
  expect(day.filter((l) => /push[- ]?ups?\b/i.test(l.exercise.name)).every((l) => left.includes(l.exercise.name))).toBe(true)
})

test('11: the day of a move is the one stored with it', () => {
  const p = new Person('pushups', 1)
  p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
  // 02:00 UTC is the day before in New York, where this runs.
  p.state.moves.push({ at: `${on(61)}T02:00:00Z`, day: on(61), to: 1 })
  expect(p.look(on(82)).kind).toBe('session')
  expect(p.look(on(83)).kind).toBe('start_test')
})

describe('12: of two copies, the one changed last counts', () => {
  const copies = (old: number, edited: number) => {
    const p = new Person('pushups', 1)
    const first = p.log(on(0), 1, [lift('wall_pushup', sets(3, old))])
    const second = { ...workout(on(0), [lift('wall_pushup', sets(edited === 0 ? 2 : 3, edited || 5))]), changed_at: `${on(1)}T09:00:00Z` }
    return [p, first, second] as const
  }
  test.each([[12, 5], [5, 12], [12, 0]])('%i then %i, in either order', (old, edited) => {
    const [p, first, second] = copies(old, edited)
    // Answered for both, so that only which copy is read decides.
    p.state.sessions![0].confirmed = [...answered(first.exercises), ...answered(second.exercises)]
    for (const workouts of [[first, second], [second, first]]) {
      const next = nextFor({ state: p.state, workouts, today: on(3), moveOf })
      expect(next).toMatchObject({ kind: 'session', passes: edited === 12 ? 1 : 0 })
    }
  })
})

test('13: a start test three weeks old with no session is asked again', () => {
  const p = new Person('pushups', 6)
  expect(p.look(on(21)).kind).toBe('session')
  expect(p.look(on(22))).toMatchObject({ kind: 'start_test', why: 'old_test' })
  expect(p.look(on(365)).kind).toBe('start_test')
  p.move(on(365), 3)
  expect(session(p, 365).step).toBe(3)
})

describe('rules that could be broken unseen', () => {
  test('lowerings: two more at most, after a session that fell short', () => {
    const p = new Person('pullup', 4)
    p.log(on(0), 4, [lift('lowering', sets(5, { reps: 1, seconds: 5 }))])
    expect(lowered(session(p, 4))).toBeLessThanOrEqual(7)
  })
  test("a session's day is where it was done, not where it is read", () => {
    // 20:00 UTC is Tuesday in Tokyo and still Monday in New York.
    const p = new Person('pushups', 1)
    const w = workout(on(0), [lift('wall_pushup', [8, 8, 8])], 20, 540)
    p.workouts.push(w)
    p.state.sessions!.push({ started_at: w.started_at, step: 1 })
    expect(session(p, 2)).toMatchObject({ due: 'wait', from: on(3) })
  })
  test("a hard day is where it was done, and so is the free week's first day", () => {
    const p = new Person('pushups', 1)
    p.workouts.push(workout(on(0), [lift('Press', [8, 8, 8], 'chest')], 20, 540))
    expect(session(p, 2)).toMatchObject({ due: 'wait', from: on(3) })
    const w = workout(on(3), [lift('wall_pushup', [8, 8, 8])], 7, -600)
    p.workouts.push(w)
    p.state.sessions!.push({ started_at: w.started_at, step: 1 })
    // 07:00 UTC on Thursday is Wednesday in Hawaii, Thursday in New York.
    expect(session(p, 3).free.until).toBe(on(8))
  })
  test('the first session back says nothing about passing', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.log(on(30), 1, [lift('wall_pushup', [12, 12, 12])])
    expect(session(p, 33).passes).toBe(0)
  })
  test('nor does the second after a long break', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.move(on(60), 1)
    p.log(on(60), 1, [lift('wall_pushup', [12, 12])])
    p.log(on(63), 1, [lift('wall_pushup', [12, 12, 12])])
    expect(session(p, 66).passes).toBe(0)
  })
  test('a new start test answers a long break for three weeks, not for good', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.move(on(60), 1)
    expect(p.look(on(81)).kind).toBe('session')
    expect(p.look(on(82)).kind).toBe('start_test')
  })
  test('old hangs do not set new ones', () => {
    const p = new Person('pullup', 2)
    p.log(on(0), 2, [lift('hang', [30, 30, 30])])
    p.move(on(100), 2)
    expect(brief([session(p, 100).blocks[0]])).toBe('hang 13s 13s')
  })
  test('no long lowering in a lighter week', () => {
    const p = new Person('pullup', 5)
    p.log(on(0), 5, [lift('lowering', sets(3, { reps: 3, seconds: 6 }))])
    expect(brief([session(p, 4).blocks[1]])).toContain('1@7s')
    expect(brief([session(p, 12).blocks[1]])).not.toContain('1@')
  })
  test('no early test after a light session', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.log(on(30), 1, [lift('wall_pushup', sets(3, { reps: 12, rpe: 6 }))])
    expect(codes(p, 33)).toEqual([])
  })
  test('warm-ups are not hard work', () => {
    const p = new Person('pushups', 1)
    const press = lift('Press', [8, 8, 8], 'chest')
    press.sets[0].is_warmup = true
    p.workouts.push(workout(on(3), [press]))
    expect(session(p, 4).due).toBe('due')
  })
  test('more than the top of the range is no gain', () => {
    const p = new Person('pushups', 5)
    for (let i = 0; i < 7; i++) p.log(on(i * 3), 5, [lift('low_step_pushup', sets(3, 12 + i))])
    expect(codes(p, 21)).toEqual(['half_step'])
  })
  test('a wrong date far ahead does not block the goal', () => {
    const p = new Person('pushups', 1)
    p.workouts.push(workout(on(30), [lift('Press', [8, 8, 8], 'chest')]))
    expect(session(p, 4).due).toBe('due')
  })
  test('the low step after floor work goes up by two at most', () => {
    const p = new Person('pushups', 5)
    p.move(on(0), 6)
    p.log(on(0), 6, [lift('floor_pushup', [1]), lift('low_step_pushup', [1, 1, 1])])
    expect(brief([session(p, 3).blocks[1]])).toBe('low_step_pushup 3 3 3')
  })
  test('no long lowering in a lighter week for misses', () => {
    const p = new Person('pullup', 5)
    for (const [i, helped] of [[4, 4, 4], [3, 3, 3], [3, 3, 2], [3, 2, 2]].entries()) {
      p.log(on(i * 4), 5, [lift('assisted_pullup', helped), lift('lowering', sets(3, { reps: 3, seconds: 6 }))])
    }
    expect(session(p, 16).why).toEqual(['deload'])
    expect(brief([session(p, 16).blocks[1]])).toBe('lowering 3@6s 3@6s')
  })
  test('a move new to a step starts no more than two over what was last done of it', () => {
    const p = new Person('pullup', 2)
    p.state.row = true
    p.log(on(0), 2, [lift('hang', [20, 13, 13]), lift('row', [2, 2, 2])])
    p.move(on(1), 3)
    expect(brief([session(p, 3).blocks[1]])).toBe('row 4 4 4')
  })
  test('a goal workout with nothing in it still takes its day, and answers no break', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.log(on(30), 1, [])
    expect(session(p, 31)).toMatchObject({ due: 'wait', waits: 'rest', why: ['break'] })
  })
})

describe('only a set answered for on a goal screen passes a test', () => {
  const full = () => [lift('wall_pushup', sets(3, 12))]
  const twice = (confirmed?: Parameters<Person['log']>[3]) => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, full(), confirmed)
    p.log(on(3), 1, full(), confirmed)
    return p
  }
  test('a set ticked empty is work done and nothing more', () => {
    const p = twice([])
    expect(session(p, 6)).toMatchObject({ passes: 0, suggestions: [] })
    expect(session(p, 4)).toMatchObject({ due: 'wait', waits: 'rest' })
    expect(plan(p, 6)).toBe('wall_pushup 12! 12! 12!')
  })
  test('one answer passes one set, not every set like it', () => {
    expect(session(twice([{ move: 'wall_pushup', reps: 12 }]), 6).passes).toBe(0)
  })
  test('the numbers must be the ones answered', () => {
    expect(session(twice(Array(3).fill({ move: 'wall_pushup', reps: 11 })), 6).passes).toBe(0)
    expect(session(twice(), 6).passes).toBe(2)
  })
  test('neither the goal, an early test nor a lowering without it', () => {
    const goal = new Person('pullup', 6)
    goal.log(on(0), 6, [lift('pullup', [1])], [])
    expect(goal.look(on(3)).kind).toBe('session')
    const early = new Person('pushups', 1)
    early.log(on(0), 1, [lift('wall_pushup', sets(3, { reps: 12, rpe: 6 }))], [])
    expect(codes(early, 3)).toEqual([])
    const lowering = new Person('pullup', 4)
    const nine = [lift('lowering', sets(3, { reps: 3, seconds: 5 }))]
    lowering.log(on(0), 4, nine, Array(3).fill({ move: 'lowering', reps: 3, seconds: 4 }))
    expect(session(lowering, 4).passes).toBe(0)
  })
  test('which sets to ask about, the typed number included', () => {
    const test_ = session(new Person('pushups', 2), 0).test
    expect(isDeciding(test_, 'counter_pushup', { reps: 12 })).toBe(true)
    expect(isDeciding(test_, 'knee_pushup', { reps: 14 })).toBe(true)
    expect(isDeciding(test_, 'counter_pushup', { reps: 11 })).toBe(false)
    expect(isDeciding(test_, 'wall_pushup', { reps: 12 })).toBe(false)
  })
})

const look = (p: Person, day: number) => ({ state: p.state, workouts: p.workouts, today: on(day), moveOf })

test('two days a week chosen: the third waits', () => {
  const p = new Person('pushups', 1)
  p.train(on(0))
  p.train(on(2))
  expect(session(p, 4).due).toBe('extra')
  p.state.days = 2
  expect(session(p, 4)).toMatchObject({ due: 'wait', waits: 'week_full', from: on(7) })
  p.state.days = 3
  expect(session(p, 4).due).toBe('due')
})

describe('practice of a finished step', () => {
  const moved = () => {
    const p = new Person('pushups', 1)
    p.train(on(0))
    p.train(on(3))
    p.move(on(4), 2)
    p.train(on(6))
    return p
  }
  const practise = (p: Person, day: number, rows: Row[]) => {
    p.log(on(day), 1, [lift('wall_pushup', rows)])
    p.state.sessions![p.state.sessions!.length - 1].practice = true
  }
  test('last time\'s numbers, nothing to decide, and only a finished step', () => {
    const p = moved()
    expect(brief(practiceFor(look(p, 9), 1)!.blocks)).toBe('wall_pushup 7 7 7')
    expect(practiceFor(look(p, 9), 2)).toBeNull()
    expect(practiceFor(look(p, 7), 1)).toMatchObject({ due: 'wait', waits: 'rest' })
    expect(practiceFor(look(p, 70), 1)).toBeNull()
  })
  test('it takes a day and a place in the week', () => {
    const p = moved()
    practise(p, 9, [12, 12, 12])
    expect(session(p, 10)).toMatchObject({ due: 'wait', waits: 'rest' })
  })
  test('it is never progress and never a step back', () => {
    const p = moved()
    const before = session(p, 12)
    practise(p, 9, [1])
    expect(session(p, 12)).toMatchObject({ step: before.step, passes: before.passes, blocks: before.blocks, suggestions: [] })
  })
  test('nor does it end a break', () => {
    const p = moved()
    practise(p, 30, [7, 7, 7])
    expect(session(p, 33)).toMatchObject({ step: 1, move: { to: 1, why: 'break' } })
  })
  test('lowerings after a lighter practice go up by two at most from it', () => {
    const p = new Person('pullup', 4)
    p.log(on(0), 4, [lift('lowering', sets(3, { reps: 3, seconds: 5 }))])
    p.move(on(1), 5)
    p.log(on(3), 4, [lift('lowering', sets(2, { reps: 2, seconds: 3 }))])
    p.state.sessions![1].practice = true
    expect(lowered(session(p, 8))).toBeLessThanOrEqual(6)
  })
})

describe('jumping ahead', () => {
  const to = (p: Person, day: number) => jumpsFor(look(p, day)).map((j) => j.step)
  test('any later height, the floor only from the step before it', () => {
    expect(to(new Person('pushups', 1), 0)).toEqual([2, 3, 4, 5])
    expect(to(new Person('pushups', 4), 0)).toEqual([5])
    expect(to(new Person('pushups', 5), 0)).toEqual([6])
    expect(to(new Person('pushups', 6), 0)).toEqual([])
  })
  test('the pull-up as far as the start test places, one step at a time for lowerings', () => {
    expect(jumpsFor(look(new Person('pullup', 1), 0))).toEqual([
      { step: 2, proof: { ask: 'hang_seconds', atLeast: 20 } }, { step: 3, proof: { ask: 'hang_seconds', atLeast: 30 } },
    ])
    expect(to(new Person('pullup', 3), 0)).toEqual([4])
    expect(to(new Person('pullup', 4), 0)).toEqual([])
  })
  test('never on a rest day or coming back', () => {
    const p = new Person('pushups', 1)
    p.train(on(0))
    expect(to(p, 1)).toEqual([])
    expect(to(p, 30)).toEqual([])
    expect(to(p, 3)).toEqual([2, 3, 4, 5])
  })
})


describe('tries at a later plate', () => {
  const to = (p: Person, day: number) => jumpsFor(look(p, day)).map((j) => j.step)
  const tried = (p: Person, day: number, step: number, ok: boolean) => {
    (p.state.tries ??= []).push({ at: `${on(day)}T12:00:00Z`, day: on(day), to: step, ok })
  }
  test('one a day in all, whether it went well or not', () => {
    for (const ok of [true, false]) {
      const p = new Person('pushups', 1)
      tried(p, 0, 5, ok)
      expect(to(p, 0)).toEqual([])
      expect(to(p, 1).length).toBeGreaterThan(0)
    }
  })
  test('after a failed try that plate and those above wait seven days', () => {
    const p = new Person('pushups', 1)
    tried(p, 0, 3, false)
    expect(to(p, 1)).toEqual([2])
    expect(to(p, 6)).toEqual([2])
    expect(to(p, 7)).toEqual([2, 3, 4, 5])
  })
  test('a passed try holds nothing back once its day is over', () => {
    const p = new Person('pushups', 1)
    tried(p, 0, 3, true)
    expect(to(p, 1)).toEqual([2, 3, 4, 5])
  })
  test('a try from further east counts as today', () => {
    const p = new Person('pushups', 1)
    tried(p, 1, 2, false)
    expect(to(p, 0)).toEqual([])
  })
  test('none on a day with a finished goal session', () => {
    const p = new Person('pushups', 1)
    p.train(on(0))
    expect(to(p, 0)).toEqual([])
  })
  test('a try is no goal session, and starts the one of its day: one set fewer', () => {
    const p = new Person('pushups', 1)
    tried(p, 0, 2, false)
    expect(session(p, 0)).toMatchObject({ due: 'due', why: [] })
    expect(plan(p, 0)).toBe('wall_pushup 6 6')
    expect(plan(p, 1)).toBe('wall_pushup 6 6 6')
  })
  test('lowerings are not cut for a try, the next block is', () => {
    const p = new Person('pullup', 4)
    tried(p, 0, 4, true)
    expect(plan(p, 0)).toBe('lowering 2@3s 2@3s | row 8 8')
  })
  test('practice on the day of a try is one set fewer too', () => {
    const p = new Person('pushups', 2)
    tried(p, 0, 3, false)
    expect(brief(practiceFor(look(p, 0), 1)!.blocks)).toBe('wall_pushup 6 6')
  })
  test('a session started by a try is not a worse one', () => {
    const p = new Person('pushups', 2)
    p.log(on(0), 2, [lift('counter_pushup', [10, 10, 10])])
    ;[10, 9, 8].forEach((n, i) => {
      tried(p, (i + 1) * 3, 3, false)
      p.log(on((i + 1) * 3), 2, [lift('counter_pushup', [n, n])])
    })
    expect(codes(p, 11)).toEqual([])
  })
})

describe('no better than long ago', () => {
  const log = (p: Person, step: number, days: number[], reps: (i: number) => number, n = 3) =>
    days.map((d, i) => p.log(on(d), step, [lift(step === 1 ? 'wall_pushup' : 'counter_pushup', sets(n, reps(i)))]))
  const every = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i * 3)
  const alternating = (i: number) => 8 + (i % 2)

  test('8, 9, 8, 9 is noticed at the tenth session, and again eight later, not in between', () => {
    const p = new Person('pushups', 2)
    const said: number[] = []
    every(0, 26).forEach((d, i) => {
      log(p, 2, [d], () => alternating(i))
      if (codes(p, d + 2).includes('half_step')) said.push(i + 1)
    })
    expect(said).toEqual([10, 18, 26])
  })
  test('where there is no height between: a new start test', () => {
    const p = new Person('pushups', 1)
    log(p, 1, every(0, 10), alternating)
    expect(codes(p, 29)).toEqual(['new_start_test'])
  })
  test('climbing is not flagged', () => {
    const p = new Person('pushups', 2)
    every(0, 20).forEach((d, i) => {
      log(p, 2, [d], () => (i % 2 ? 3 : 4) + Math.floor(i / 4))
      expect(codes(p, d + 2)).toEqual([])
    })
  })
  const stillBelow = (p: Person, from: number) => every(from, 8).forEach((d, i) => {
    log(p, 2, [d], () => 6 + (i % 2))
    expect(codes(p, d + 2)).not.toContain('half_step')
  })
  test('not while still below after a break', () => {
    const p = new Person('pushups', 2)
    log(p, 2, every(0, 9), (i) => 11 - (i % 2))
    p.log(on(39), 2, [lift('counter_pushup', [6, 6])])
    stillBelow(p, 45)
  })
  test('not while still below after a lighter week', () => {
    const p = new Person('pushups', 2)
    log(p, 2, every(0, 9), (i) => [6, 7, 8, 9, 10, 11, 10, 9, 8][i])
    p.log(on(27), 2, [lift('counter_pushup', [8, 8])])
    stillBelow(p, 36)
  })
})
