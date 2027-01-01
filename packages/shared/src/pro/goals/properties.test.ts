// What must hold whatever a person does: many made-up lives, seeded, looked at every day.

import { random } from '../try/history'
import { lift, moveOf, on, Person, workout } from './fixtures'
import { LOWERINGS, PLANS, TIMED, type Goal, type Move } from './plans'
import { nextFor, type Input, type Next } from './next'

interface Looked { day: number; next: Extract<Next, { kind: 'session' }> }

/** A life of 200 days: sessions done well or badly or not at all, breaks, moves taken or not,
 *  hard days beside them, workouts deleted and edited. */
function live(goal: Goal, seed: number) {
  const r = random(seed)
  const p = new Person(goal, 1 + Math.floor(r() * (goal === 'pushups' ? 6 : 4)))
  const trained: Looked[] = []
  const good = 0.4 + r() * 0.6
  let away = 0
  for (let d = 0; d < 200; d++) {
    if (away > 0) { away--; continue }
    if (r() < 0.02) { away = Math.floor(r() * 70); continue }
    if (r() < 0.15) p.workouts.push(workout(on(d), [lift('Hard', [8, 8, 8], goal === 'pushups' ? 'chest' : 'lats')], 7))
    if (r() < 0.4) continue
    let next = p.look(on(d))
    if (next.kind === 'start_test') { p.move(on(d), 1 + Math.floor(r() * 4), 8); next = p.look(on(d)) }
    if (next.kind !== 'session') break
    if (next.due === 'wait') continue
    const offer = next.suggestions.find((s) => s.to)
    if (offer && r() < 0.8) { p.move(on(d), offer.to!, 8); next = p.look(on(d)) }
    if (next.kind !== 'session') break
    if (next.due === 'wait') continue
    trained.push({ day: d, next })
    p.train(on(d), (_, asked) => (r() < good ? asked : Math.max(0, asked - Math.floor(r() * 4))), r() < 0.2 ? 6 : 8)
  }
  return { p, trained }
}

const lives = (['pushups', 'pullup'] as Goal[]).flatMap((goal) =>
  Array.from({ length: 40 }, (_, i) => ({ goal, seed: i + 1, ...live(goal, i + 1) })))

const each = (fn: (l: (typeof lives)[number]) => void) => () => lives.forEach(fn)

const input = (p: Person, today: string): Input => ({ state: p.state, workouts: p.workouts, today, moveOf })

test('the lives are long enough to mean something', () => {
  const all = lives.flatMap((l) => l.trained)
  expect(all.length).toBeGreaterThan(1500)
  expect(all.some((t) => t.next.why.includes('deload'))).toBe(true)
  expect(all.some((t) => t.next.why.includes('long_break'))).toBe(true)
  expect(all.some((t) => t.next.move)).toBe(true)
  expect(new Set(all.map((t) => `${t.next.blocks[0].move}`)).size).toBeGreaterThan(9)
})

test('never two days running and never more than three in seven', each(({ trained }) => {
  const days = trained.map((t) => t.day)
  days.forEach((d, i) => {
    if (i) expect(d - days[i - 1]).toBeGreaterThanOrEqual(2)
    expect(days.filter((x) => x <= d && x > d - 7).length).toBeLessThanOrEqual(3)
  })
}))

test('lowerings: 12 at most, two more than last time at most, 2 x 2 at 3 s first', each(({ trained }) => {
  let last: { day: number; count: number } | undefined
  for (const { day, next } of trained) {
    const block = next.blocks.find((b) => b.move === 'lowering')
    if (!block) continue
    const count = block.sets.reduce((a, s) => a + s.reps!, 0)
    expect(count).toBeLessThanOrEqual(12)
    if (!last || day - last.day >= 10) expect(block.sets).toEqual(LOWERINGS[4][0].reps.map((reps) => ({ reps, seconds: 3 })))
    else expect(count - last.count).toBeLessThanOrEqual(2)
    last = { day, count }
  }
}))

test('never a move up without two passes running, or three easy sets at the top', each(({ p, trained }) => {
  trained.forEach(({ next }, i) => {
    const up = next.suggestions.find((s) => s.code === 'move_up' || s.code === 'early_test')
    if (!up) return
    expect(up.to).toBe(next.step + 1)
    const apart = (x: string, y: string) => (Date.parse(y) - Date.parse(x)) / 86_400_000 >= 9.5
    const all = p.state.sessions!.slice(0, i)
    // A session planned light after time away says nothing either way.
    const before = all.filter((s, at) => s.step === next.step && !(at && apart(all[at - 1].started_at, s.started_at)
      && (p.workouts.find((w) => w.started_at === s.started_at)!.exercises[0]?.sets.length ?? 0) < 3))
    const sessions = before.map((s) => p.workouts.find((w) => w.started_at === s.started_at)!)
    const passes = (n: number) => next.test.some((group) => group.every((need) => {
      const sets = sessions[sessions.length - n].exercises.filter((e) => moveOf(e) === need.move).flatMap((e) => e.sets)
      const ok = sets.filter((s) => (TIMED.includes(need.move) ? s.duration ?? 0 : s.reps) >= need.value
        && (s.duration ?? 0) >= (need.seconds ?? 0))
      return ok.length >= need.sets || (need.move === 'row' && !p.workouts.some((w) => w.exercises.some((e) => moveOf(e) === 'row')))
    }))
    if (up.code === 'move_up') expect([passes(1), passes(2)]).toEqual([true, true])
    else expect(sessions[sessions.length - 1].exercises[0].sets.filter((s) => s.reps >= 12 && s.rpe === 6).length).toBeGreaterThanOrEqual(3)
  })
}))

test('a target is never more than two over (a hang: three seconds) what was last done of that move', each(({ p, trained }) => {
  trained.forEach(({ next }, i) => {
    // After eight weeks away nothing from before says what can be done: it starts at the bottom.
    for (const block of next.why.includes('long_break') ? [] : next.blocks) {
      const move: Move = block.move
      // Lowerings have their own rule; the low step after floor work is a share of 24.
      if (move === 'lowering' || (next.step === 6 && move === 'low_step_pushup')) continue
      let was: number[] = []
      for (let j = i - 1; j >= 0 && !was.length; j--) {
        const w = p.workouts.find((x) => x.started_at === p.state.sessions![j].started_at)!
        was = w.exercises.filter((e) => moveOf(e) === move).flatMap((e) => e.sets)
          .map((s) => (TIMED.includes(move) ? s.duration ?? 0 : s.reps))
          // A set with nothing in it says nothing.
          .filter((v) => v > 0)
      }
      if (!was.length) continue
      // Back on a step after a break, a move not done since starts at the bottom of its range.
      const floor = PLANS[p.state.goal][next.step - 1].work.find((w) => w.move === move)?.min
      const before = i ? p.workouts.find((x) => x.started_at === p.state.sessions![i - 1].started_at) : undefined
      if (next.why.includes('break') && !before?.exercises.some((e) => moveOf(e) === move) && block.sets.every((s) => (s.reps ?? s.seconds)! <= floor!)) continue
      // Step 2's one try is two over the best ever, not over last time's work sets.
      const most = Math.max(...(move === 'hang' ? p.workouts.flatMap((w) => w.exercises.filter((e) => moveOf(e) === 'hang')
        .flatMap((e) => e.sets.map((s) => s.duration ?? 0))) : was))
      for (const s of block.sets) expect((s.reps ?? s.seconds)!).toBeLessThanOrEqual(Math.max(most + (move === 'hang' || move === 'feet_hang' ? 3 : 2), move === 'hang' ? 23 : 0))
    }
  })
}))

test('a deciding try longer than the work is never asked three times running', each(({ trained }) => {
  const tries = trained.map(({ next }) => next.step === 7 && next.blocks[0].sets[0].reps === 10)
  // Twice running only to confirm a pass.
  tries.forEach((t, i) => {
    if (i > 1 && t && tries[i - 1] && tries[i - 2]) expect(trained[i].next.passes).toBeGreaterThan(0)
  })
}))

test('the order of what goes in changes nothing', each(({ p }) => {
  const today = on(201)
  const turned: Input = {
    ...input(p, today),
    state: { ...p.state, moves: [...p.state.moves].reverse(), sessions: [...p.state.sessions!].reverse() },
    workouts: [...p.workouts].reverse(),
  }
  expect(nextFor(turned)).toEqual(nextFor(input(p, today)))
}))

test('nothing that goes in is changed, and a deleted workout is as if never done', each(({ p, trained }) => {
  if (!trained.length) return
  const today = on(201)
  const frozen = JSON.stringify([p.state, p.workouts])
  const gone = p.state.sessions![p.state.sessions!.length - 1].started_at
  const without = nextFor({ ...input(p, today), workouts: p.workouts.filter((w) => w.started_at !== gone) })
  const never = nextFor({
    ...input(p, today),
    state: { ...p.state, sessions: p.state.sessions!.slice(0, -1) },
    workouts: p.workouts.filter((w) => w.started_at !== gone),
  })
  expect(without).toEqual(never)
  expect(JSON.stringify([p.state, p.workouts])).toBe(frozen)
}))
