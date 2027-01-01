// The third review's findings, each with its own input.

import type { Move } from './plans'
import { brief, lift, moveOf, on, Person, type Row } from './fixtures'
import { jumpsFor, nextFor, practiceFor, type Next } from './next'

type Session = Extract<Next, { kind: 'session' }>
const session = (p: Person, day: number, now?: string, offset?: number): Session => {
  const next = nextFor({ state: p.state, workouts: p.workouts, today: on(day), now, tz_offset_minutes: offset, moveOf })
  if (next.kind !== 'session') throw new Error(next.kind)
  return next
}
const sets = (n: number, v: Row) => Array<Row>(n).fill(v)
const at = (day: number, clock: string) => `${on(day)}T${clock}:00Z`

/** Every target met, every offered step taken, one session every gap, gaps in turn. */
function climb(p: Person, gaps: number[], sessions: number, before?: (day: number) => void): number {
  let day = 0
  for (let i = 0; i < sessions; i++) {
    const next = p.look(on(day))
    if (next.kind === 'reached') return PLAN_END
    if (next.kind !== 'session') throw new Error(next.kind)
    const up = next.suggestions.find((s) => s.code === 'move_up')
    if (up) p.move(on(day), up.to!, 8)
    before?.(day)
    p.train(on(day))
    day += gaps[i % gaps.length]
  }
  const next = p.look(on(day))
  return next.kind === 'session' ? next.step : PLAN_END
}
const PLAN_END = 99

describe('1: training irregularly, every target met, still moves up', () => {
  const gaps = [[10, 4], [12, 5], [10, 9], [14, 7], [3, 3, 11], [3, 4, 3, 4, 12]]
  test.each(gaps.map((g) => [g.join('/'), g]))('push-ups from the wall, gaps %s', (_, g) => {
    expect(climb(new Person('pushups', 1), g as number[], 40)).toBeGreaterThan(1)
  })
  test.each(gaps.map((g) => [g.join('/'), g]))('push-ups step 5 and pull-up step 3, gaps %s', (_, g) => {
    expect(climb(new Person('pushups', 5), g as number[], 40)).toBeGreaterThan(5)
    const p = new Person('pullup', 3)
    p.state.row = true
    expect(climb(p, g as number[], 40)).toBeGreaterThan(3)
  })
  test('one long gap keeps the passes and is one set fewer; two in four is how they train', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [12, 12, 12])])
    expect(session(p, 12)).toMatchObject({ why: ['break'], passes: 1 })
    p.train(on(12))
    expect(session(p, 15).passes).toBe(1)
    p.train(on(15))
    expect(session(p, 27).why).toEqual([])
  })
})

describe('2: after the goal, practice never closes', () => {
  const done = () => {
    const p = new Person('pushups', 7)
    p.log(on(0), 7, [lift('floor_pushup', [10])])
    return p
  }
  const practise = (p: Person, day: number, step: number) => {
    const s = practiceFor({ state: p.state, workouts: p.workouts, today: on(day), moveOf }, step)
    if (!s) return null
    const w = p.log(on(day), step, s.blocks.map((b) => lift(b.move, b.sets.map((x) => x.reps!))))
    p.state.sessions![p.state.sessions!.length - 1].practice = true
    expect(w).toBeTruthy()
    return brief(s.blocks)
  }
  test('practised every three days: open past day 56, with all its sets', () => {
    const p = done()
    for (let d = 3; d <= 90; d += 3) expect(practise(p, d, 3)).not.toBeNull()
    expect(practise(p, 93, 3)).toMatch(/^sofa_pushup \d+ \d+ \d+$/)
  })
  test('after a year off it starts low', () => {
    const p = done()
    expect(practise(p, 400, 3)).toBe('sofa_pushup 6 6')
    expect(practise(p, 403, 6)).toBe('floor_pushup 1 1 1 1 | low_step_pushup 7 7')
  })
})

describe('3: a failed try closes what is above it, and a miss on a try day counts', () => {
  test('the plate and all above are closed for a week', () => {
    const p = new Person('pushups', 1)
    p.log(on(0), 1, [lift('wall_pushup', [8, 8, 8])])
    p.state.tries = [{ at: at(2, '08:00'), day: on(2), to: 3, ok: false }]
    const look = (d: number) => jumpsFor({ state: p.state, workouts: p.workouts, today: on(d), moveOf }).map((j) => j.step)
    expect(look(5)).toEqual([2])
    expect(look(9)).toEqual([2, 3, 4, 5])
  })
  const tryBefore = (p: Person) => (day: number) => {
    const open = jumpsFor({ state: p.state, workouts: p.workouts, today: on(day), moveOf })
    if (open.length) (p.state.tries ??= []).push({ at: at(day, '08:00'), day: on(day), to: open[0].step, ok: false })
  }
  test.each([[[3, 4]], [[7]], [[14, 7]], [[10, 4]]])('a try before each session, gaps %j, still moves up', (gaps) => {
    const p = new Person('pushups', 1)
    expect(climb(p, gaps, 30, tryBefore(p))).toBeGreaterThan(1)
  })
  test('falling from 12 to 1 on try days gets easier', () => {
    const p = new Person('pushups', 1)
    const asked: string[] = []
    for (let i = 0; i < 12; i++) {
      const day = i * 7
      tryBefore(p)(day)
      asked.push(...session(p, day).suggestions.map((s) => s.code))
      p.log(on(day), 1, [lift('wall_pushup', sets(2, 12 - i))])
    }
    expect(asked).toContain('fewer_sets')
  })
})

describe('4: practice is as light as the day', () => {
  const look = (p: Person, day: number, step: number) =>
    brief(practiceFor({ state: p.state, workouts: p.workouts, today: on(day), moveOf }, step)!.blocks)
  test('a lighter week', () => {
    const p = new Person('pushups', 4)
    p.log(on(0), 3, [lift('sofa_pushup', [12, 12, 12])])
    ;[10, 9, 8, 7].forEach((v, i) => p.log(on(3 + i * 3), 4, [lift('bench_pushup', [v, v, v])]))
    expect(session(p, 15).why).toEqual(['deload'])
    expect(look(p, 15, 3)).toBe('sofa_pushup 12 12')
  })
  test('the second session after a long break', () => {
    const p = new Person('pushups', 4)
    p.log(on(0), 3, [lift('sofa_pushup', [12, 12, 12])])
    p.move(on(60), 4)
    p.log(on(60), 3, [lift('sofa_pushup', [6, 6])])
    expect(session(p, 63).why).toEqual(['long_break'])
    expect(look(p, 63, 3)).toBe('sofa_pushup 6 6')
  })
})

describe('5: the last steps say they take long, and offer the step back', () => {
  test.each([['pushups', 7, 'floor_pushup'], ['pullup', 5, 'lowering'], ['pullup', 6, 'lowering']] as const)('%s step %i', (goal, step, move) => {
    const p = new Person(goal, step)
    p.state.row = true
    const value: Row = move === 'lowering' ? { reps: 2, seconds: 3 } : 8
    for (let i = 0; i < 14; i++) p.log(on(i * 3), step, [lift(move, sets(3, value))])
    const seen = new Set<string>()
    for (let i = 7; i <= 14; i++) {
      for (const s of nextFor({ state: p.state, workouts: p.workouts.slice(0, i), today: on(i * 3), moveOf }).kind === 'session'
        ? (nextFor({ state: p.state, workouts: p.workouts.slice(0, i), today: on(i * 3), moveOf }) as Session).suggestions : []) {
        seen.add(`${s.code} ${s.to}`)
      }
    }
    expect([...seen]).toEqual([`long_step ${step - 1}`])
  })
})

describe('6: a step back answers a break only when made in it', () => {
  const p = () => {
    const x = new Person('pushups', 4)
    x.log(on(0), 4, [lift('bench_pushup', [8, 8, 8])])
    return x
  }
  test('back and up again the next day', () => {
    const x = p()
    x.move(on(1), 3)
    x.move(on(1), 4, 19)
    expect(session(x, 41)).toMatchObject({ step: 3, move: { to: 3, why: 'break' } })
  })
  test('made three weeks in', () => {
    const x = p()
    x.move(on(22), 3)
    expect(session(x, 41).step).toBe(3)
    expect(session(x, 41).move).toBeUndefined()
  })
})

describe('7: sets of three only when a test showed it', () => {
  const floor = (p: Person, day: number) => brief([session(p, day).blocks[0]])
  test('moved up and everything deleted: singles', () => {
    const p = new Person('pushups', 5)
    p.log(on(0), 5, [lift('low_step_pushup', [12, 12, 12]), lift('floor_pushup', [1])])
    p.move(on(3), 6)
    p.workouts = []
    expect(floor(p, 4)).toBe('floor_pushup 1 1 1 1 1')
  })
  test('the start test, a new start test and a passed try', () => {
    expect(floor(new Person('pushups', 6), 0)).toBe('floor_pushup 3 3 3')
    const again = new Person('pushups', 3)
    again.state.moves.push({ at: at(1, '08:00'), day: on(1), to: 6, test: true })
    expect(floor(again, 1)).toBe('floor_pushup 3 3 3')
    const tried = new Person('pushups', 5)
    tried.state.tries = [{ at: at(1, '08:00'), day: on(1), to: 6, ok: true }]
    tried.move(on(1), 6)
    expect(floor(tried, 3)).toBe('floor_pushup 3 3 3')
  })
})

describe('8: 36 hours, a week of 168, and a second at a time', () => {
  // `day` is the calendar day where the person stood; the instant and the zone are their own.
  const lowering = (p: Person, day: number, when: string, offset: number) => {
    const w = p.log(on(day), 4, [lift('lowering', sets(2, { reps: 2, seconds: 3 }))])
    w.started_at = when
    w.tz_offset_minutes = offset
    p.state.sessions![p.state.sessions!.length - 1].started_at = when
  }
  test('Los Angeles to Tokyo: 17 hours is rest, 36 is enough', () => {
    const p = new Person('pullup', 4)
    // Day 0, 20:00 in Los Angeles; then 06:00 on day 2 in Tokyo.
    lowering(p, 0, at(1, '04:00'), -480)
    expect(session(p, 2, at(1, '21:00'), 540)).toMatchObject({ due: 'wait', waits: 'rest', from: on(3) })
    expect(session(p, 3, at(2, '16:00'), 540).due).not.toBe('wait')
  })
  test('lowerings at most twice in 7 times 24 hours', () => {
    const p = new Person('pullup', 4)
    lowering(p, 0, at(1, '08:00'), -600)
    lowering(p, 4, at(4, '17:00'), 0)
    // Seven calendar days after the first, and not yet 168 hours.
    expect(session(p, 7, at(7, '20:00'), 0)).toMatchObject({ due: 'wait', waits: 'week_full' })
    expect(session(p, 8, at(8, '09:00'), 0).due).not.toBe('wait')
  })
  test.each([5, 6])('a lowering is never more than a second longer than last time (%is)', (low) => {
    const p = new Person('pullup', 5)
    p.log(on(0), 5, [lift('lowering', [{ reps: 1, seconds: 7 }, ...sets(2, { reps: 3, seconds: 5 })])])
    p.log(on(3), 5, [lift('lowering', sets(3, { reps: 3, seconds: low }))])
    const block = session(p, 6).blocks.find((b) => b.move === 'lowering')!
    expect(Math.max(...block.sets.map((s) => s.seconds!))).toBeLessThanOrEqual(low + 1)
  })
})


describe('a pull-up held at the lowerings by long gaps is told', () => {
  const told = (days: number[], today: number, step = 4) => {
    const p = new Person('pullup', step)
    p.state.row = true
    for (const d of days) p.log(on(d), step, [lift('lowering', sets(2, { reps: 2, seconds: 3 }))])
    return session(p, today).suggestions.filter((s) => s.code === 'needs_closer')
  }
  test('two gaps of ten days in the last four, today\'s included', () => {
    expect(told([0, 10, 14], 24)).toEqual([{ code: 'needs_closer', to: 3 }])
    expect(told([0, 10, 20, 23], 26)).toEqual([{ code: 'needs_closer', to: 3 }])
  })
  test('not for one, nor for nine days, nor for gaps long past, nor at another step', () => {
    expect(told([0, 3, 6], 16)).toEqual([])
    expect(told([0, 9, 18, 27], 36)).toEqual([])
    expect(told([0, 10, 20, 23, 26, 29], 32)).toEqual([])
    // The fifth gap back no longer counts.
    expect(told([0, 10, 20, 23, 26], 29)).toEqual([])
    expect(told([0, 10, 14], 24, 5)).toEqual([])
  })
})

describe('passes and the session that follows time away', () => {
  const passedTwice = (step = 2, move: Move = 'counter_pushup') => {
    const p = new Person('pushups', step)
    for (const d of [0, 3]) p.log(on(d), step, [lift(move, [12, 12, 12])])
    return p
  }
  test('a very weak light session loses them', () => {
    const p = passedTwice()
    p.log(on(18), 2, [lift('counter_pushup', [3, 2])])
    expect(session(p, 21)).toMatchObject({ passes: 0, suggestions: [] })
  })
  test('a light session at the test number in every set keeps them', () => {
    const p = passedTwice()
    p.log(on(18), 2, [lift('counter_pushup', [12, 12])])
    expect(session(p, 21).suggestions).toEqual([{ code: 'move_up', to: 3 }])
    const one = passedTwice()
    one.log(on(18), 2, [lift('counter_pushup', [12, 11])])
    expect(session(one, 21).passes).toBe(0)
  })
  test.each([21, 50])('%i days away clears them, today and after the next session', (away) => {
    const p = passedTwice(1, 'wall_pushup')
    expect(session(p, 3 + away).passes).toBe(0)
    p.log(on(3 + away), 1, [lift('wall_pushup', [12, 12])])
    expect(session(p, 6 + away).passes).toBe(0)
  })
  test('a clear drop on a try day clears them', () => {
    const p = passedTwice()
    p.state.tries = [{ at: at(6, '08:00'), day: on(6), to: 4, ok: false }]
    p.log(on(6), 2, [lift('counter_pushup', [3, 2])])
    expect(session(p, 9)).toMatchObject({ passes: 0, suggestions: [] })
    const same = passedTwice()
    same.state.tries = p.state.tries
    same.log(on(6), 2, [lift('counter_pushup', [12, 12])])
    expect(session(same, 9).passes).toBe(2)
  })
})

describe('at home the calendar alone; across zones the hours too', () => {
  const done = (p: Person, day: number, clock: string, offset: number) => {
    const w = p.log(on(day), 4, [lift('lowering', sets(2, { reps: 2, seconds: 3 }))])
    w.started_at = new Date(Date.parse(at(day, clock)) - offset * 60_000).toISOString()
    w.tz_offset_minutes = offset
    p.state.sessions![p.state.sessions!.length - 1].started_at = w.started_at
  }
  /** Looked at on `day` at a clock time where the reader stands. */
  const seen = (p: Person, day: number, clock: string, offset: number) => {
    const next = nextFor({ state: p.state, workouts: p.workouts, today: on(day), moveOf,
      now: new Date(Date.parse(at(day, clock)) - offset * 60_000).toISOString(), tz_offset_minutes: offset })
    if (next.kind !== 'session') throw new Error(next.kind)
    return next
  }
  test('Monday and Thursday at 18:00, then Monday a minute early', () => {
    const p = new Person('pullup', 4)
    done(p, 0, '18:00', 120)
    done(p, 3, '18:00', 120)
    expect(seen(p, 7, '17:59', 120).due).toBe('due')
  })
  test('Monday 22:00, Wednesday 07:00', () => {
    const p = new Person('pullup', 4)
    done(p, 0, '22:00', 120)
    expect(seen(p, 2, '07:00', 120).due).toBe('due')
  })
  test('the clocks going forward is not a journey', () => {
    const p = new Person('pullup', 4)
    done(p, 0, '18:00', 60)
    done(p, 3, '18:00', 60)
    expect(seen(p, 7, '17:59', 120).due).toBe('due')
  })
  test('the day it is free from is the day it opens, later today included', () => {
    const p = new Person('pullup', 4)
    // Monday 22:00 in Los Angeles is Tuesday 14:00 in Tokyo; 36 hours on is Thursday 02:00 there.
    done(p, 0, '22:00', -480)
    expect(seen(p, 2, '07:00', 540)).toMatchObject({ due: 'wait', from: on(3) })
    expect(seen(p, 3, '03:00', 540).due).not.toBe('wait')
    // Monday 08:00 there: open on Wednesday from 13:00 in Tokyo.
    const early = new Person('pullup', 4)
    done(early, 0, '08:00', -480)
    expect(seen(early, 2, '07:00', 540)).toMatchObject({ due: 'wait', from: on(2) })
    expect(seen(early, 2, '14:00', 540).due).not.toBe('wait')
  })
  test('a year of Mondays and Thursdays at whatever hour is never turned away', () => {
    const p = new Person('pullup', 4)
    const clocks = ['18:00', '17:59', '22:00', '07:00', '12:30', '06:15', '21:45']
    const turned: string[] = []
    for (let i = 0; i < 104; i++) {
      const day = Math.floor(i / 2) * 7 + (i % 2) * 3
      // The clocks change twice.
      const offset = day % 364 > 27 && day % 364 < 238 ? 120 : 60
      const clock = clocks[i % clocks.length]
      const next = seen(p, day, clock, offset)
      if (next.due === 'wait') turned.push(`${day} ${clock} ${next.waits}`)
      done(p, day, clock, offset)
    }
    expect(turned).toEqual([])
  })
})

describe('a step back during a break answers it', () => {
  const p = () => {
    const x = new Person('pushups', 4)
    x.log(on(0), 4, [lift('bench_pushup', [8, 8, 8])])
    return x
  }
  test('made on day 15, looked at on day 22: one step', () => {
    const x = p()
    x.move(on(15), 3)
    expect(session(x, 22)).toMatchObject({ step: 3 })
    expect(session(x, 22).move).toBeUndefined()
  })
  test('made before day 10, it is not the answer', () => {
    const x = p()
    x.move(on(9), 3)
    expect(session(x, 40)).toMatchObject({ step: 2, move: { to: 2 } })
  })
  test('undone, it is not the answer', () => {
    const x = p()
    x.move(on(12), 3)
    x.move(on(13), 4)
    expect(session(x, 40)).toMatchObject({ step: 3, move: { to: 3 } })
  })
})

describe('what a floor try showed is used, whatever came before', () => {
  const tried = (before: (p: Person) => void) => {
    const p = new Person('pushups', 5)
    before(p)
    p.state.tries = [{ at: at(12, '08:00'), day: on(12), to: 6, ok: true }]
    p.state.moves.push({ at: at(12, '08:00'), day: on(12), to: 6 })
    return p
  }
  const floor = (p: Person, day: number) => brief([session(p, day).blocks[0]])
  test('after sessions at step 5', () => {
    const p = tried((x) => x.log(on(9), 5, [lift('low_step_pushup', [12, 12, 12]), lift('floor_pushup', [1])]))
    expect(floor(p, 13)).toBe('floor_pushup 3 3 3')
  })
  test('after singles on the floor long before, and only for the first session', () => {
    const p = tried((x) => x.log(on(9), 6, [lift('floor_pushup', [1, 1, 1, 1, 1])]))
    expect(floor(p, 13)).toBe('floor_pushup 3 3 3')
    p.log(on(13), 6, [lift('floor_pushup', [1, 1, 1])])
    expect(floor(p, 16)).toBe('floor_pushup 1 1 1 1 1')
  })
})

test('an unanswered light session holds no pass, and an unanswered try day is no drop', () => {
  const passed = () => {
    const p = new Person('pushups', 2)
    for (const d of [0, 3]) p.log(on(d), 2, [lift('counter_pushup', [12, 12, 12])])
    return p
  }
  const light = passed()
  light.log(on(18), 2, [lift('counter_pushup', [12, 12])], [])
  expect(session(light, 21).passes).toBe(0)
  const tried = passed()
  tried.state.tries = [{ at: at(6, '08:00'), day: on(6), to: 4, ok: false }]
  tried.log(on(6), 2, [lift('counter_pushup', [12, 12])], [])
  expect(session(tried, 9).passes).toBe(2)
})

test('after a passed floor try the old sets on the floor are not climbed from', () => {
  const p = new Person('pushups', 5)
  p.log(on(9), 6, [lift('floor_pushup', [2, 2, 2])])
  p.state.tries = [{ at: at(12, '08:00'), day: on(12), to: 6, ok: true }]
  p.state.moves.push({ at: at(12, '08:00'), day: on(12), to: 6 })
  expect(brief([session(p, 13).blocks[0]])).toBe('floor_pushup 3 3 3')
})

describe('a long gap that cost a pass at the lowerings is said', () => {
  test('gaps of 3, 3, 3 and 11 days, every target met', () => {
    const p = new Person('pullup', 4)
    p.state.row = true
    let day = 0
    let told = 0
    for (let i = 0; i < 70; i++) {
      const next = session(p, day)
      expect(next.passes).toBeLessThan(2)
      const says = next.suggestions.some((s) => s.code === 'needs_closer')
      if (says && i >= 60) told++
      p.train(on(day))
      day += [3, 3, 3, 11][i % 4]
    }
    expect(told).toBeGreaterThan(0)
  })
})

describe('the light plan, done as asked, keeps the passes', () => {
  const passed = (step: number, move: Move, values: number[], extra: [Move, number[]][] = []) => {
    const p = new Person('pullup', step)
    p.state.row = true
    for (const d of [0, 3]) p.log(on(d), step, [lift(move, values), ...extra.map(([m, v]) => lift(m, v))])
    return p
  }
  test.each([
    ['a hang after the long one of a try', 2, 'hang', [30, 20, 20], [['scap_pull', [8, 8, 8]], ['row', [8, 8, 8]]], 15],
    ['a test of one set, five then fours', 5, 'assisted_pullup', [5, 4, 4], [['lowering', [2, 2, 2]]], 13],
  ] as const)('%s', (_, step, move, values, extra, back) => {
    const p = passed(step, move, [...values], extra.map(([m, v]) => [m, [...v]] as [Move, number[]]))
    expect(session(p, back).passes).toBe(2)
    p.train(on(back))
    expect(session(p, back + 3).passes).toBe(2)
  })
})

describe('with three days chosen, the third session of the week is due', () => {
  const third = (days: 2 | 3 | undefined, goal: 'pushups' | 'pullup' = 'pushups', step = 1) => {
    const p = new Person(goal, step)
    p.state.days = days
    const move: Move = step === 4 ? 'lowering' : 'wall_pushup'
    for (const d of [0, 2]) p.log(on(d), step, [lift(move, [step === 4 ? { reps: 2, seconds: 3 } : 8])])
    return p
  }
  test('three chosen: due; no choice: extra; two: none', () => {
    expect(session(third(3), 4).due).toBe('due')
    expect(session(third(undefined), 4).due).toBe('extra')
    expect(session(third(2), 4)).toMatchObject({ due: 'wait', waits: 'week_full' })
  })
  test('rest still holds, and the lowerings stay at two', () => {
    expect(session(third(3), 3)).toMatchObject({ due: 'wait', waits: 'rest' })
    expect(session(third(3, 'pullup', 4), 4)).toMatchObject({ due: 'wait', waits: 'week_full' })
  })
})

test('a test of one set: one set of the light session reaching it keeps the passes, short of the plan', () => {
  const p = new Person('pullup', 5)
  for (const d of [0, 3]) p.log(on(d), 5, [lift('assisted_pullup', [5, 4, 4]), lift('lowering', [2, 2, 2])])
  p.log(on(13), 5, [lift('assisted_pullup', [5, 3]), lift('lowering', [1])])
  expect(session(p, 16).passes).toBe(2)
})

test('the word for a lost pass goes once the long gap is behind', () => {
  const p = new Person('pullup', 4)
  p.log(on(0), 4, [lift('lowering', sets(3, { reps: 3, seconds: 5 }))])
  for (const d of [11, 14, 17, 20, 23]) p.log(on(d), 4, [lift('lowering', sets(2, { reps: 2, seconds: 3 }))])
  const says = (today: number, done: number) => nextFor({ state: p.state, workouts: p.workouts.slice(0, done), today: on(today), moveOf })
  expect(says(17, 3)).toMatchObject({ suggestions: [{ code: 'needs_closer', to: 3 }] })
  expect(says(26, 6)).toMatchObject({ suggestions: [] })
})
