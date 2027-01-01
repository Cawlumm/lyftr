// The safety rules of the training review: a session left early, misses, sets to the limit, pulling, knees.

import { brief, lift, moveOf, on, Person, type Row } from './fixtures'
import { PLANS, type Move } from './plans'
import { leaveOut, type Next } from './next'

type Session = Extract<Next, { kind: 'session' }>
const session = (p: Person, day: number): Session => {
  const next = p.look(on(day))
  if (next.kind !== 'session') throw new Error(next.kind)
  return next
}
const plan = (p: Person, day: number) => brief(session(p, day).blocks)
const sets = (n: number, v: Row) => Array<Row>(n).fill(v)

/** Two full sessions at the bench, then one left after a single set. */
function left(): Person {
  const p = new Person('pushups', 4)
  p.train(on(0))
  p.train(on(3))
  p.leave(on(6), [lift('bench_pushup', [8])])
  return p
}

describe('a session left early', () => {
  test('the next one uses what was done, one set fewer, no test', () => {
    const back = session(left(), 9)
    expect(back.why).toEqual(['ended'])
    expect(brief(back.blocks)).toBe('bench_pushup 8 8')
    expect(back.suggestions).toEqual([])
  })

  test('never more work than the one before asked', () => {
    const p = left()
    const work = (blocks: Session['blocks']) => blocks.reduce((n, b) => n + b.sets.reduce((m, s) => m + (s.reps ?? s.seconds ?? 0), 0), 0)
    expect(work(session(p, 9).blocks)).toBeLessThan(work([{ move: 'bench_pushup', sets: [{ reps: 8 }, { reps: 8 }, { reps: 8 }], rest: 0 }]))
  })

  test('a move not reached counts as left early too', () => {
    const p = new Person('pullup', 2)
    p.leave(on(0), [lift('hang', [10, 10, 10])])
    const next = session(p, 3)
    expect(next.why).toEqual(['ended'])
    expect(next.blocks.every((b) => b.sets.length <= 2)).toBe(true)
  })

  test('the one after the light one is normal again', () => {
    const p = left()
    p.train(on(9))
    expect(session(p, 12).why).toEqual([])
  })

  test('left again, it stays light', () => {
    const p = left()
    p.leave(on(9), [lift('bench_pushup', [3])])
    expect(session(p, 12).blocks[0].sets).toHaveLength(2)
  })

  test('a goal begun before what is asked was kept, or with things kept that are gone, still loads', () => {
    const p = left()
    p.state.sessions = p.state.sessions!.map(({ asked: _, ...s }) => ({ ...s, pain: true }))
    Object.assign(p.state, { pain: { at: `${on(6)}T18:00:00Z`, day: on(6) } })
    expect(session(p, 9).why).toEqual([])
  })
})

describe('after a miss', () => {
  test('what was done is asked, not one more; one more again after it is all done', () => {
    const p = new Person('pushups', 1)
    p.train(on(0), () => 8)
    expect(plan(p, 3)).toBe('wall_pushup 9 9 9')
    p.train(on(3), () => 8)
    expect(plan(p, 6)).toBe('wall_pushup 8 8 8')
    p.train(on(6))
    expect(plan(p, 9)).toBe('wall_pushup 9 9 9')
  })

  test('one short set is a miss', () => {
    const p = new Person('pushups', 1)
    let n = 0
    p.train(on(0))
    p.train(on(3), (_, asked) => (n++ === 2 ? asked - 2 : asked))
    expect(plan(p, 6)).toBe('wall_pushup 7 7 5')
  })

  test('someone who can do 8 is never asked for 9 twice running', () => {
    const p = new Person('pushups', 1)
    const asked: number[] = []
    for (let i = 0; i < 10; i++) asked.push(p.train(on(i * 3), (_, n) => Math.min(8, n)).blocks[0].sets[0].reps!)
    asked.forEach((v, i) => { if (i && v === 9) expect(asked[i - 1]).not.toBe(9) })
  })

  test('the half step is offered after three sessions with no gain', () => {
    const p = new Person('pushups', 3)
    const codes: string[][] = []
    for (let i = 0; i < 7; i++) codes.push(p.train(on(i * 3), (_, n) => Math.min(8, n)).suggestions.map((s) => s.code))
    // 6, 7 and 8 are gains; the three after that are none.
    expect(codes.map((c) => c.includes('half_step'))).toEqual([false, false, false, false, false, false, true])
  })
})

describe('pulling', () => {
  test('step 2 has feet-helped pull-ups beside the hang', () => {
    expect(PLANS.pullup[1].work.find((w) => w.move === 'assisted_pullup')).toMatchObject({ sets: 3, min: 5 })
    expect(plan(new Person('pullup', 2), 0)).toContain('assisted_pullup 5 5 5')
  })

  test('no row at all: feet-helped pull-ups from step 2, not before', () => {
    for (const step of [2, 3, 4]) {
      const p = new Person('pullup', step)
      p.state.row = false
      expect(plan(p, 0)).toContain('assisted_pullup 5 5 5')
    }
    const first = new Person('pullup', 1)
    first.state.row = false
    expect(plan(first, 0)).toBe('feet_hang 10s 10s 10s')
  })

  test('hangs grow three seconds a session', () => {
    const p = new Person('pullup', 1)
    p.train(on(0))
    expect(plan(p, 3)).toContain('feet_hang 13s 13s 13s')
  })

  test('the free hang is offered once all three helped hangs reach 12 s', () => {
    const p = new Person('pullup', 1)
    p.log(on(0), 1, [lift('feet_hang', sets(3, 12))])
    expect(plan(p, 3)).toContain('hang 10s')
  })

  test('the pulldown stays in steps 1 to 3', () => {
    const lifts = ['Wide-Grip Lat Pulldown', 'Seated Cable Rows', 'Chin-Up'].map((name) => ({ exercise: { name } }))
    const blocks = [{ move: 'row' as Move, sets: [], rest: 0 }]
    for (const step of [1, 2, 3]) expect(leaveOut('pullup', blocks, lifts, step).map((l) => l.exercise.name)).toEqual(['Seated Cable Rows'])
    expect(leaveOut('pullup', blocks, lifts, 4)).toHaveLength(3)
    expect(leaveOut('pullup', [], lifts, 2)).toEqual([])
  })

  test('dips are left out for push-ups', () => {
    const lifts = [{ exercise: { name: 'Dips - Triceps Version' } }, { exercise: { name: 'Barbell Curl' } }]
    expect(leaveOut('pushups', [], lifts, 3)).toHaveLength(1)
  })
})

describe('knees', () => {
  test('at steps 2 and 3 the knees get 3 to 8, at step 4 they do as the hands', () => {
    for (const step of [2, 3]) expect(session(new Person('pushups', step), 0).blocks[0].knees).toEqual([3, 3, 3])
    expect(session(new Person('pushups', 4), 0).blocks[0].knees).toBeUndefined()
  })

  test('3 x 8 on the knees passes steps 2 and 3, and the number climbs to it', () => {
    const p = new Person('pushups', 3)
    for (let i = 0; i < 7; i++) p.kneel(on(i * 3))
    expect(session(p, 21).suggestions).toContainEqual({ code: 'move_up', to: 4 })
    expect(session(p, 21).blocks[0].knees).toEqual([8, 8, 8])
  })

  test('the wall a step back passes step 2 and not step 3', () => {
    for (const [step, moves] of [[2, true], [3, false]] as const) {
      const p = new Person('pushups', step)
      p.log(on(0), step, [lift('wall_pushup', sets(3, 12))])
      p.log(on(3), step, [lift('wall_pushup', sets(3, 12))])
      expect(session(p, 6).suggestions.some((s) => s.code === 'move_up')).toBe(moves)
    }
  })
})
