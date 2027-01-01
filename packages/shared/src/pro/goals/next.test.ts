// A table of cases for every rule.

import { brief, lift, moveOf, on, Person, workout, type Row } from './fixtures'
import { LOWERINGS, type Move } from './plans'
import { freeWeek, leaveOut, nextFor, type Next } from './next'

type Session = Extract<Next, { kind: 'session' }>
const session = (p: Person, day: number): Session => {
  const next = p.look(on(day))
  if (next.kind !== 'session') throw new Error(next.kind)
  return next
}
const plan = (p: Person, day: number) => brief(session(p, day).blocks)
const codes = (p: Person, day: number) => session(p, day).suggestions.map((s) => s.code)

/** A person with these sessions done, one every `gap` days: [move, values] each. */
function after(step: number, rows: Row[][], { move = 'wall_pushup' as Move, gap = 3 } = {}): Person {
  const p = new Person('pushups', step)
  rows.forEach((r, i) => p.log(on(i * gap), step, [lift(move, r)]))
  return p
}
const sets = (n: number, v: Row) => Array<Row>(n).fill(v)

describe('targets', () => {
  test.each<[string, Row[][], string]>([
    ['first ever: the bottom', [], 'wall_pushup 6 6 6'],
    ['one more than last time, set by set', [[8, 7, 6]], 'wall_pushup 9 8 7'],
    ['up to the top', [[12, 12, 11]], 'wall_pushup 12! 12! 12!'],
    ['under the bottom stays one more, not the bottom', [[3, 3, 2]], 'wall_pushup 4 4 3'],
    ['a set not done takes the lowest done', [[8, 7]], 'wall_pushup 9 8 8'],
    ['more than the top is the top', [[20, 20, 20]], 'wall_pushup 12! 12! 12!'],
  ])('%s', (_, history, want) => {
    expect(plan(after(1, history), history.length * 3)).toBe(want)
  })

  test('warm-up sets and exercises that are not the goal are not read', () => {
    const p = new Person('pushups', 1)
    const work = lift('wall_pushup', [8, 8, 8])
    work.sets.push({ set_number: 4, reps: 40, weight: 0, is_warmup: true })
    p.log(on(0), 1, [work, lift('Bench Press', [5, 5])])
    expect(plan(p, 3)).toBe('wall_pushup 9 9 9')
  })

  test('two minutes between push-up sets, three for the first pull-up lift', () => {
    expect(session(new Person('pushups', 1), 0).blocks[0].rest).toBe(120)
    expect(session(new Person('pullup', 1), 0).blocks.map((b) => b.rest)).toEqual([180, 90])
  })
})

describe('passing a step', () => {
  const full = sets(3, 12)
  test('one pass is not enough, two running offer the next step', () => {
    expect(codes(after(1, [full]), 3)).toEqual([])
    expect(session(after(1, [full]), 3).passes).toBe(1)
    expect(session(after(1, [full, full]), 6).suggestions).toEqual([{ code: 'move_up', to: 2 }])
  })
  test('a session short of it in between starts over', () => {
    expect(codes(after(1, [full, [12, 12, 11], full]), 9)).toEqual([])
  })
  test('the step stays until the move is accepted', () => {
    const p = after(1, [full, full])
    expect(session(p, 6).step).toBe(1)
    p.move(on(6), 2)
    expect(plan(p, 6)).toBe('counter_pushup 6 6 6')
    expect(session(p, 6).passes).toBe(0)
  })
  test('going back a step starts two under what was done there, and counts afresh', () => {
    const p = after(1, [full, full])
    p.move(on(5), 2)
    p.log(on(6), 2, [lift('counter_pushup', [6, 6, 6])])
    p.move(on(7), 1)
    expect(plan(p, 9)).toBe('wall_pushup 10 10 10')
    expect(codes(p, 9)).toEqual([])
  })
  test('a deleted or edited workout takes its pass with it', () => {
    const p = after(1, [full, full])
    const kept = p.workouts
    p.workouts = kept.slice(0, 1)
    expect(codes(p, 6)).toEqual([])
    p.workouts = [kept[0], workout(on(3), [lift('wall_pushup', [12, 12, 9])])]
    expect(codes(p, 6)).toEqual([])
    expect(plan(p, 6)).toBe('wall_pushup 12! 12! 10')
  })
  test('a workout that does not start at the recorded time does not count', () => {
    const p = after(1, [full, full])
    p.state.sessions![1] = { started_at: `${on(3)}T17:00:01Z`, step: 1 }
    expect(codes(p, 6)).toEqual([])
  })
  test('the same workout saved and still queued is read once', () => {
    const p = after(1, [full])
    p.workouts.push(p.workouts[0])
    expect(session(p, 3).passes).toBe(1)
  })

  test('step 5 adds one floor push-up once the low step is at the top, and needs it', () => {
    const p = after(5, [sets(3, 11)], { move: 'low_step_pushup' })
    expect(plan(p, 3)).toBe('low_step_pushup 12! 12! 12! | floor_pushup 1!')
    p.log(on(3), 5, [lift('low_step_pushup', full)])
    p.log(on(6), 5, [lift('low_step_pushup', full)])
    expect(codes(p, 9)).toEqual([])
    p.log(on(9), 5, [lift('low_step_pushup', full), lift('floor_pushup', [1])])
    p.log(on(12), 5, [lift('low_step_pushup', full), lift('floor_pushup', [1])])
    expect(session(p, 15).suggestions).toEqual([{ code: 'move_up', to: 6 }])
  })

  test('step 7: a fresh set of 10 after three at the top, and it ends the goal at once', () => {
    const p = new Person('pushups', 6)
    p.move(on(0), 7, 8)
    p.log(on(0), 7, [lift('floor_pushup', [8, 8, 8])])
    expect(plan(p, 3)).toBe('floor_pushup 10! 8 8')
    p.log(on(3), 7, [lift('floor_pushup', [9, 8, 8])])
    // Not again right after a try that fell short.
    expect(plan(p, 6)).toBe('floor_pushup 8 8 8')
    p.log(on(6), 7, [lift('floor_pushup', [8, 8, 8])])
    expect(plan(p, 9)).toBe('floor_pushup 10! 8 8')
    p.log(on(9), 7, [lift('floor_pushup', [10, 8, 8])])
    expect(p.look(on(12)).kind).toBe('reached')
  })

  test('a try that falls short, by any amount, is not asked again the next time', () => {
    for (const got of [9, 8]) {
      const p = new Person('pushups', 6)
      p.move(on(0), 7, 8)
      p.log(on(0), 7, [lift('floor_pushup', [8, 8, 8])])
      p.train(on(3), (_, n) => (n === 10 ? got : n))
      expect(plan(p, 6)).toBe('floor_pushup 8 8 8')
    }
  })

  test('three sets at the top with four left offer the next test at once', () => {
    const easy = { reps: 12, rpe: 6 }
    expect(session(after(1, [sets(3, easy)]), 3).suggestions).toEqual([{ code: 'early_test', to: 2 }])
    expect(codes(after(1, [[easy, easy, { reps: 12, rpe: 8 }]]), 3)).toEqual([])
    expect(codes(after(1, [sets(3, 12)]), 3)).toEqual([])
    // Not where the test also needs the floor.
    expect(codes(after(5, [sets(3, easy)], { move: 'low_step_pushup' }), 3)).toEqual([])
  })

  test('knees stand in at steps 2 to 4, not at 5', () => {
    const two = after(2, [sets(3, 12), sets(3, 12)], { move: 'knee_pushup' })
    expect(codes(two, 6)).toEqual(['move_up'])
    const five = after(5, [sets(3, 12)], { move: 'knee_pushup' })
    expect(session(five, 3).passes).toBe(0)
  })
})

describe('step 6', () => {
  const floor = (p: Person, day: number) => brief([session(p, day).blocks[0]])
  test('five on the floor in the start test: sets of three', () => {
    expect(plan(new Person('pushups', 6), 0)).toBe('floor_pushup 3 3 3 | low_step_pushup 5 5 5')
  })
  test('from the low step: singles, then one further, then sets', () => {
    const p = after(5, [sets(3, 12)], { move: 'low_step_pushup' })
    p.move(on(1), 6)
    expect(plan(p, 3)).toBe('floor_pushup 1 1 1 1 1 | low_step_pushup 6 6 6')
    expect(session(p, 3).blocks[0]).toMatchObject({ rest: 60, stopWhenSlow: true })
    p.log(on(3), 6, [lift('floor_pushup', [1, 1, 1])])
    expect(floor(p, 6)).toBe('floor_pushup 1 1 1 1 1')
    p.log(on(6), 6, [lift('floor_pushup', [1, 1, 1, 1, 1])])
    expect(floor(p, 9)).toBe('floor_pushup 2 1 1 1 1')
    p.log(on(9), 6, [lift('floor_pushup', [3, 1, 1, 1, 1])])
    expect(floor(p, 12)).toBe('floor_pushup 2 2 2')
    // Sets of two do not send them back to singles.
    p.log(on(12), 6, [lift('floor_pushup', [2, 2, 2])])
    expect(floor(p, 15)).toBe('floor_pushup 3 3 3')
  })
  test('fewer singles is not a miss', () => {
    const p = new Person('pushups', 5)
    p.move(on(0), 6)
    ;[5, 4, 3, 2, 1].forEach((n, i) => p.log(on(i * 3), 6, [lift('floor_pushup', sets(n, 1))]))
    expect(codes(p, 15)).toEqual([])
  })
})

describe('misses', () => {
  const down = [sets(3, 10), sets(3, 9), sets(3, 8), sets(3, 7)]
  test('two misses change nothing but the numbers', () => {
    expect(codes(after(2, down.slice(0, 3), { move: 'counter_pushup' }), 9)).toEqual([])
  })
  test('three in a row: ask about pain and one set fewer, same numbers', () => {
    const p = after(2, down, { move: 'counter_pushup' })
    expect(codes(p, 12)).toEqual(['fewer_sets'])
    expect(plan(p, 12)).toBe('counter_pushup 7 7')
    expect(session(p, 12).why).toEqual(['deload'])
  })
  test('the lighter week lasts seven days, then offers a step back until a gain', () => {
    const p = after(2, down, { move: 'counter_pushup' })
    p.log(on(12), 2, [lift('counter_pushup', sets(2, 7))])
    expect(codes(p, 15)).toEqual(['fewer_sets'])
    expect(session(p, 19).suggestions).toEqual([{ code: 'step_back', to: 1 }])
    p.log(on(19), 2, [lift('counter_pushup', sets(3, 11))])
    expect(codes(p, 22)).toEqual([])
  })
  test('without a gain: between two heights after three sessions, else a new start test after six', () => {
    const flat = Array<Row[]>(7).fill(sets(3, 8))
    expect(codes(after(2, flat.slice(0, 3), { move: 'counter_pushup' }), 9)).toEqual([])
    expect(codes(after(2, flat.slice(0, 4), { move: 'counter_pushup' }), 12)).toEqual(['half_step'])
    expect(codes(after(1, flat), 21)).toEqual(['new_start_test'])
  })
})

describe('breaks', () => {
  const base = () => {
    const p = new Person('pushups', 1)
    p.move(on(0), 3)
    p.log(on(0), 2, [lift('counter_pushup', [12, 12, 12])])
    p.log(on(3), 3, [lift('sofa_pushup', [9, 9, 9])])
    return p
  }
  test.each<[number, number, string, string]>([
    [9, 3, 'sofa_pushup 10 10 10', ''],
    [10, 3, 'sofa_pushup 9 9', 'break'],
    [20, 3, 'sofa_pushup 9 9', 'break'],
    [21, 2, 'counter_pushup 10 10', 'break'],
    [55, 2, 'counter_pushup 10 10', 'break'],
  ])('%i days away', (away, step, want, why) => {
    const s = session(base(), 3 + away)
    expect([s.step, brief(s.blocks), s.why.join()]).toEqual([step, want, why])
    expect(s.move).toEqual(away >= 21 ? { to: 2, why: 'break' } : undefined)
  })
  test('the step back is taken once', () => {
    const p = base()
    p.train(on(30))
    const next = session(p, 33)
    expect([next.step, next.move, next.why.join(), brief(next.blocks)])
      .toEqual([2, undefined, '', 'counter_pushup 11 11 11'])
  })
  test('56 days: a new start test, then one set fewer twice, from the bottom', () => {
    const p = base()
    expect(p.look(on(59))).toMatchObject({ kind: 'start_test', why: 'long_break', away: 56 })
    p.move(on(59), 3, 9)
    expect(plan(p, 59)).toBe('sofa_pushup 6 6')
    p.train(on(59))
    expect([plan(p, 62), session(p, 62).why.join()]).toEqual(['sofa_pushup 7 7', 'long_break'])
    p.train(on(62))
    expect(plan(p, 65)).toBe('sofa_pushup 8 8 8')
  })
  test('one long gap keeps the passes', () => {
    const p = after(1, [sets(3, 12), sets(3, 12)])
    expect(codes(p, 13)).toEqual([])
    p.log(on(14), 1, [lift('wall_pushup', [12, 12])])
    expect(session(p, 17).passes).toBe(2)
    expect(codes(p, 17)).toEqual(['move_up'])
  })
})

describe('days', () => {
  const one = () => after(1, [sets(3, 8)])
  test('never the day of a session or the day after', () => {
    expect(session(one(), 0)).toMatchObject({ due: 'wait', waits: 'rest', from: on(2) })
    expect(session(one(), 1)).toMatchObject({ due: 'wait', from: on(2) })
    expect(session(one(), 2).due).toBe('due')
  })
  test('two a week are due, a third is extra, a fourth waits', () => {
    const p = after(1, [sets(3, 8), sets(3, 8)], { gap: 2 })
    expect(session(p, 4).due).toBe('extra')
    p.log(on(4), 1, [lift('wall_pushup', sets(3, 8))])
    expect(session(p, 6)).toMatchObject({ due: 'wait', waits: 'week_full', from: on(7) })
  })
  test.each<[string, string, number, string]>([
    ['chest yesterday', 'chest', 3, 'wait'],
    ['triceps the same day', 'triceps', 3, 'wait'],
    ['legs yesterday', 'quadriceps', 3, 'due'],
    ['two sets only', 'chest', 2, 'due'],
  ])('%s', (name, muscle, n, due) => {
    const p = new Person('pushups', 1)
    p.workouts.push(workout(on(name.includes('same') ? 4 : 3), [lift('Press', sets(n, 8), muscle)]))
    expect(session(p, 4).due).toBe(due)
  })
  test('pulling holds the pull-up back, pressing does not', () => {
    const p = new Person('pullup', 1)
    p.workouts.push(workout(on(0), [lift('Press', [8, 8, 8], 'chest')]))
    expect(session(p, 1).due).toBe('due')
    p.workouts.push(workout(on(0), [lift('Pulldown', [8, 8, 8], 'lats')], 19))
    expect(session(p, 1)).toMatchObject({ due: 'wait', waits: 'hard_work' })
  })
  test("a day is the workout's own, across a change of time zone", () => {
    const p = new Person('pushups', 1)
    // 20:00 UTC on Monday is Tuesday 05:00 in Tokyo, and still Monday in New York, where this runs.
    // 07:00 UTC on Friday is Thursday 21:00 in Hawaii, and already Friday in New York.
    const tokyo = workout(on(0), [lift('wall_pushup', [8, 8, 8])], 20, 540)
    const hawaii = workout(on(4), [lift('wall_pushup', [9, 9, 9])], 7, -600)
    p.workouts = [tokyo, hawaii]
    p.state.sessions = [tokyo]
      .map((w) => ({ started_at: w.started_at, step: 1 }))
    expect(session(p, 2)).toMatchObject({ due: 'wait', from: on(3) })
    p.state.sessions.push({ started_at: hawaii.started_at, step: 1 })
    expect(session(p, 4)).toMatchObject({ due: 'wait', from: on(5) })
    expect(session(p, 5).due).toBe('extra')
  })
})

describe('pull-up', () => {
  const at = (step: number) => new Person('pullup', step)
  test.each<[number, string]>([
    [1, 'feet_hang 10s 10s 10s | row 8 8 8'],
    [2, 'hang 13s 13s 13s | scap_pull 8 8 8 | assisted_pullup 5 5 5 | row 8! 8! 8!'],
    [3, 'top_hold 5s 5s 5s 5s | row 8 8 8'],
    [4, 'lowering 2@3s 2@3s | row 8 8 8'],
    [5, 'assisted_pullup 3 3 3 | lowering 2@3s 2@3s'],
    [6, 'pullup 1! | assisted_pullup 3 3 3 | lowering 2@3s 2@3s'],
  ])('first session of step %i', (step, want) => expect(plan(at(step), 0)).toBe(want))

  test('lowerings build by at most two, to 3 x 3 at 5 s, then pass', () => {
    const p = at(4)
    const seen: string[] = []
    for (let d = 0; d < 20; d += 4) seen.push(brief([p.train(on(d)).blocks[0]]))
    expect(seen).toEqual([
      'lowering 2@3s 2@3s', 'lowering 2@3s 2@3s 2@3s', 'lowering 3@4s 3@4s 2@4s',
      'lowering 3@5s! 3@5s! 3@5s!', 'lowering 4@5s! 3@5s! 3@5s!',
    ])
    expect(codes(p, 20)).toEqual(['move_up'])
  })
  test('after ten days without lowerings, 2 x 2 again', () => {
    const p = at(4)
    for (let d = 0; d < 12; d += 4) p.train(on(d))
    expect(plan(p, 18)).toBe('lowering 2@3s 2@3s | row 10 10')
  })
  test('a lowering with no seconds on it does not move up the ladder', () => {
    const p = at(4)
    p.log(on(0), 4, [lift('lowering', [2, 2])])
    expect(brief([session(p, 4).blocks[0]])).toBe('lowering 2@3s 2@3s')
  })
  test('two sessions a week at most once there are lowerings', () => {
    const p = at(4)
    p.train(on(0))
    p.train(on(2))
    expect(session(p, 4)).toMatchObject({ due: 'wait', waits: 'week_full' })
  })
  test('step 5 ends at one lowering of 8 s', () => {
    const p = at(5)
    let next = session(p, 0)
    let d = 0
    for (; !next.suggestions.length && d < 80; d += 4) {
      p.train(on(d), (m, n) => (m === 'assisted_pullup' ? 3 : n))
      next = session(p, d + 4)
    }
    expect(next.suggestions).toEqual([{ code: 'move_up', to: 6 }])
    expect(brief([next.blocks[1]])).toBe('lowering 1@8s! 3@6s 3@6s')
  })
  test('step 5 also passes with five helped ones in a set', () => {
    const p = at(5)
    for (let d = 0; d < 16; d += 4) p.train(on(d))
    expect(codes(p, 16)).toEqual(['move_up'])
  })
  test('one strict pull-up reaches the goal', () => {
    const p = at(6)
    p.train(on(0), (m, n) => (m === 'pullup' ? 0 : n))
    expect(p.look(on(4)).kind).toBe('session')
    p.train(on(4))
    expect(p.look(on(8)).kind).toBe('reached')
  })
  test('step 2 holds two thirds of the best, three seconds more than last time at most', () => {
    const p = at(2)
    p.log(on(0), 2, [lift('hang', [13, 13, 13])])
    p.log(on(3), 2, [lift('hang', [29, 13, 13])])
    expect(brief([session(p, 6).blocks[0]])).toBe('hang 16s 16s 16s')
  })
})

describe('the free week', () => {
  const p = () => after(1, [sets(3, 8)])
  test('open before the first goal workout', () => {
    expect(session(new Person('pushups', 1), 0).free).toEqual({ open: true, done: 0 })
  })
  test('seven days from the first goal workout, and two workouts whatever the days', () => {
    expect(session(p(), 6).free).toEqual({ open: true, until: on(6), done: 1 })
    expect(session(p(), 7).free.open).toBe(true)
    const two = after(1, [sets(3, 8), sets(3, 8)])
    expect(session(two, 6).free.open).toBe(true)
    expect(session(two, 7).free.open).toBe(false)
  })
  test('one for the account, not one a goal', () => {
    const first = after(1, [sets(3, 8), sets(3, 8)])
    const second = new Person('pullup', 1)
    const next = nextFor({ state: second.state, others: [first.state], workouts: first.workouts, today: on(20), moveOf })
    expect(next.free.open).toBe(false)
    expect(freeWeek([first.state], [], on(20)).open).toBe(true)
  })
})

test('the lifts of the day the session takes the place of', () => {
  const day = ['Barbell Bench Press', 'Incline Dumbbell Press', 'Machine Chest Press', 'Wide-Grip Lat Pulldown', 'Pullups', 'Seated Cable Rows', 'Bent Over Row', 'Upright Row', 'Squat']
    .map((name) => ({ exercise: { name } }))
  const left = (goal: 'pushups' | 'pullup', p: Person) => leaveOut(goal, session(p, 0).blocks, day, session(p, 0).step).map((l) => l.exercise.name)
  expect(left('pushups', new Person('pushups', 1))).toEqual(['Barbell Bench Press', 'Machine Chest Press'])
  expect(left('pullup', new Person('pullup', 1))).toEqual(['Seated Cable Rows'])
  expect(left('pullup', new Person('pullup', 4))).toEqual(['Wide-Grip Lat Pulldown', 'Pullups', 'Seated Cable Rows'])
})

test('no level of lowering adds more than two, none is over 12, both start at 2 x 2 at 3 s', () => {
  for (const ladder of Object.values(LOWERINGS)) {
    expect(ladder[0]).toEqual({ reps: [2, 2], seconds: 3 })
    const totals = ladder.map((l) => l.reps.reduce((a, b) => a + b, 0))
    expect(Math.max(...totals)).toBeLessThanOrEqual(12)
    totals.slice(1).forEach((t, i) => expect(t - totals[i]).toBeLessThanOrEqual(2))
  }
})
