// Random walks through everything that goes wrong: sets missed, sessions left half done, workouts
// edited and deleted, flights both ways, breaks of nine days to over a year, heights with nothing
// safe to try. Held against what was DONE, never against what was planned.

import { daysBetween, workoutDay } from '../../utils/dateUtils'
import { random } from '../try/history'
import { answered, lift, moveOf, on, Person } from './fixtures'
import { PLANS, TIMED, type Goal, type Move } from './plans'
import { jumpsFor, nextFor, practiceFor, type Next } from './next'
import { startTest, type Answer } from './start'

type Session = Extract<Next, { kind: 'session' }>

/** What the walks ran into, so that a walk which meets nothing cannot pass for a check. */
const met = new Set<string>()

function walk(goal: Goal, seed: number) {
  const r = random(seed)
  const int = (n: number) => Math.floor(r() * n)
  /** A start test with made-up answers; returns the step and checks it against what got a yes. */
  const test_ = (): number => {
    const answers: Answer[] = []
    let yes = 1
    for (;;) {
      const s = startTest(goal, answers)
      if (s.done) {
        if (!('step' in s)) return 1
        if (goal === 'pushups') expect(s.step).toBeLessThanOrEqual(yes)
        else expect(s.step).toBeLessThanOrEqual(4)
        return s.step
      }
      const q = s.question.ask
      if (s.question.ask === 'floor') answers.push((['not_yet', 'a_few', 'five_or_more', 'not_sure'] as const)[int(4)])
      else if (s.question.ask === 'five') {
        const answer = (['yes', 'yes', 'yes', 'no', 'no_surface'] as const)[int(5)]
        if (answer === 'yes') yes = Math.max(yes, s.question.level)
        answers.push(answer)
      }
      else if (q === 'strict_pullup') answers.push('no')
      else answers.push(q === 'hang_seconds' ? int(45) : int(12))
    }
  }
  let proven = test_()
  const p = new Person(goal, proven)
  p.state.row = ([true, false, undefined] as const)[int(3)]
  p.state.days = ([2, 3, undefined] as const)[int(3)]
  // Where the person stands, in minutes from UTC.
  let offset = 0
  const flags: boolean[] = []
  let prev: { step: number; done: Map<Move, [number, number]> } | undefined
  let trained = 0
  const skill = 0.5 + r() * 0.5
  const goalWorkouts = () => {
    const starts = new Set(p.state.sessions!.map((x) => x.started_at))
    return p.workouts.filter((w) => starts.has(w.started_at))
  }

  for (let d = 0; d < 500; d++) {
    if (r() < 0.02) { d += [9, 10, 11, 20, 21, 30, 55, 56, 90, 400][int(10)]; continue }
    if (r() < 0.04) offset = [-600, -300, 0, 330, 540, 720][int(6)]
    // Somebody editing what they once logged, or throwing it away.
    if (r() < 0.03 && p.workouts.length) p.workouts.splice(int(p.workouts.length), 1)
    if (r() < 0.04 && p.workouts.length) {
      const i = int(p.workouts.length)
      p.workouts[i] = {
        ...p.workouts[i],
        exercises: p.workouts[i].exercises.map((e) => ({ ...e, sets: e.sets.slice(0, 1 + int(e.sets.length || 1)) })),
      }
    }
    if (r() < 0.45) continue
    // 17:00 on this day where they are.
    const now = new Date(Date.parse(`${on(d)}T17:00:00Z`) - offset * 60_000).toISOString()
    const see = () => nextFor({ state: p.state, workouts: p.workouts, today: on(d), now, tz_offset_minutes: offset, moveOf })
    let next = see()
    if (next.kind === 'start_test') {
      proven = test_()
      p.move(on(d), proven, 8)
      next = see()
    }
    if (next.kind !== 'session') break
    if (next.due === 'wait') continue
    const look = { state: p.state, workouts: p.workouts, today: on(d), now, tz_offset_minutes: offset, moveOf }
    // A later plate tried: passed, or nothing changes.
    const jumps = jumpsFor(look)
    if (jumps.length && r() < 0.03) {
      const to = jumps[int(jumps.length)].step
      expect(to).toBeGreaterThan(next.step)
      if (goal === 'pushups' && to === 6) expect(next.step).toBe(5)
      if (goal === 'pullup') expect(to).toBeLessThanOrEqual(Math.max(3, next.step + 1))
      const ok = r() < 0.5
      ;(p.state.tries ??= []).push({ at: `${on(d)}T08:00:00Z`, day: on(d), to, ok })
      expect(jumpsFor(look)).toEqual([])
      next = see()
      if (next.kind !== 'session' || next.due === 'wait') continue
      if (ok) {
        proven = Math.max(proven, to)
        p.move(on(d), to, 9)
        next = see()
        if (next.kind !== 'session' || next.due === 'wait') continue
      }
    }
    // A finished step done again instead.
    const again = next.step > 1 && r() < 0.06 ? practiceFor({ ...look, state: p.state }, 1 + int(next.step - 1)) : null
    const offer = next.suggestions.find((s) => s.to)
    if (again) {
      // nothing of today's plan is touched
    } else if (offer && r() < 0.8) {
      if (offer.code !== 'step_back') proven = Math.max(proven, offer.to!)
      p.move(on(d), offer.to!, 9)
      next = see()
    } else if (r() < 0.02 && next.step > 1) {
      p.move(on(d), next.step - 1, 9)
      next = see()
    }
    if (next.kind !== 'session') break
    if (next.due === 'wait') continue
    if (next.move && !again) {
      p.move(on(d), next.move.to, 10)
      next = see()
    }
    const s: Pick<Session, 'step' | 'blocks' | 'why' | 'suggestions'> = again ? { ...again, why: [], suggestions: [] } : next as Session
    for (const what of [...s.why, ...s.suggestions.map((x) => x.code), `${goal} ${s.step}`]) met.add(what)

    // What is there now, newest last, and only from after the last break of eight weeks.
    const there = goalWorkouts().sort((a, b) => a.started_at.localeCompare(b.started_at))
    const days = there.map((w) => workoutDay(w))
    let since = 0
    days.forEach((day, i) => { if (i && daysBetween(days[i - 1], day) >= 56) since = i })
    const fresh = days.length && daysBetween(days[days.length - 1], on(d)) >= 56 ? [] : there.slice(since)
    const lastOf = (move: Move) => {
      for (let i = fresh.length - 1; i >= 0; i--) {
        // A practice is no part of a real session's plan; a practice goes by everything.
        if (!again && move !== 'lowering' && p.state.sessions!.find((x) => x.started_at === fresh[i].started_at)!.practice) continue
        const got = fresh[i].exercises.filter((e) => moveOf(e) === move).flatMap((e) => e.sets)
          .map((x) => (TIMED.includes(move) ? x.duration ?? 0 : x.reps)).filter((v) => v > 0)
        if (got.length) return { got, day: days[since + i] }
      }
      return undefined
    }

    // Never two goal days running, never over the week's cap.
    expect(days.filter((day) => !(on(d) > day && daysBetween(day, on(d)) >= 2))).toEqual([])
    const lowers = s.blocks.some((b) => b.move === 'lowering')
    const cap = Math.min(p.state.days ?? 3, lowers || (goal === 'pullup' && s.step >= 4) ? 2 : 3)
    expect(days.filter((day) => daysBetween(day, on(d)) < 7).length).toBeLessThan(cap)

    // Never within 36 hours of the last one, and lowerings never three times in 168.
    const hoursAgo = (w: { started_at: string }) => Math.abs(Date.parse(now) - Date.parse(w.started_at)) / 3_600_000
    // Only where a clock differs: at home the calendar days are the whole rule.
    const abroad = (w: { tz_offset_minutes?: number }) => Math.abs(w.tz_offset_minutes! - offset) > 60
    expect(there.filter((w) => hoursAgo(w) < 36 && abroad(w))).toEqual([])
    if (lowers) {
      const week = there.filter((w) => hoursAgo(w) < 168 && w.exercises.some((e) => moveOf(e) === 'lowering' && e.sets.some((x) => x.reps > 0)))
      if (week.some(abroad)) expect(week.length).toBeLessThan(2)
      const before = [...there].reverse().flatMap((w) => [w.exercises.filter((e) => moveOf(e) === 'lowering')
        .flatMap((e) => e.sets).filter((x) => x.reps > 0).map((x) => x.duration ?? 0)]).find((x) => x.length)
      const longest = s.blocks.find((b) => b.move === 'lowering')!.sets.map((x) => x.seconds!)
      if (before) expect(Math.max(...longest)).toBeLessThanOrEqual(Math.max(...before) + 1)
    }

    // Never a step, so never the floor, that no test or pass stands behind.
    expect(s.step).toBeLessThanOrEqual(proven)

    for (const block of s.blocks) {
      const move = block.move
      const values = block.sets.map((x) => (x.reps ?? x.seconds)!)
      const last = lastOf(move)
      if (move === 'lowering') {
        const count = values.reduce((a, b) => a + b, 0)
        if (last && daysBetween(last.day, on(d)) < 10) {
          expect(count - last.got.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(2)
        } else expect(block.sets).toEqual([{ reps: 2, seconds: 3 }, { reps: 2, seconds: 3 }])
        continue
      }
      // With nothing recent to go by, no more than a start: the bottom of a range, or a first try.
      const work = PLANS[goal].flatMap((x) => x.work).filter((w) => w.move === move)
      const start = move === 'hang' ? 23 : move === 'assisted_pullup' ? 5 : move === 'low_step_pushup' && s.step === 6 ? 7
        : move === 'floor_pushup' ? (s.step === 7 ? 5 : 3) : Math.max(...work.map((w) => w.min), 1)
      const by = move === 'hang' || move === 'feet_hang' ? 3 : 2
      const most = last ? Math.max(...last.got) + by : start
      // Step 2's one try is two over the best held, not over last time.
      const best = move === 'hang' ? Math.max(20, ...fresh.flatMap((w) => w.exercises.filter((e) => moveOf(e) === 'hang')
        .flatMap((e) => e.sets.map((x) => x.duration ?? 0)))) + 3 : 0
      for (const v of values) expect(v).toBeLessThanOrEqual(Math.max(most, best))
    }

    // Trained: all of it, short of it, or left half way. Where they are is the day's offset.
    const half = r() < 0.08
    const exercises = (half ? s.blocks.slice(0, 1) : s.blocks).map((b) => lift(b.move,
      (half ? b.sets.slice(0, 1) : b.sets).flatMap((x) => {
        const asked = (x.reps ?? x.seconds)!
        const got = r() < skill ? asked : Math.max(0, asked - int(4))
        if (r() < 0.05 || !got) return []
        const rpe = r() < 0.2 ? 6 : 8
        return [TIMED.includes(b.move) ? { seconds: got, rpe } : { reps: got, seconds: x.seconds, rpe }]
      })))
    // Some were ticked on the ordinary screen and never answered for.
    const w = p.log(on(d), s.step, exercises, answered(exercises).filter(() => r() < 0.9))
    w.started_at = now
    w.tz_offset_minutes = offset
    p.state.sessions![p.state.sessions!.length - 1].started_at = w.started_at
    if (again) p.state.sessions![p.state.sessions!.length - 1].practice = true
    trained++
    if (again) { met.add('practice'); continue }

    const done = new Map<Move, [number, number]>()
    for (const e of exercises) {
      const got = e.sets.map((x) => (TIMED.includes(moveOf(e)!) ? x.duration ?? 0 : x.reps))
      if (got.length) done.set(moveOf(e)!, [got.reduce((a, b) => a + b, 0), Math.max(...got)])
    }
    const progress = !!prev && (prev.step !== s.step || [...done].some(([m, [sum, top]]) => {
      const was = prev!.done.get(m)
      return !was || sum > was[0] || top > was[1]
    }))
    flags.push(progress || !!s.suggestions.length || !!s.why.length)
    prev = { step: s.step, done }
  }

  // Never twelve sessions in a row with nothing to show and nothing said.
  let quiet = 0
  for (const f of flags) {
    quiet = f ? 0 : quiet + 1
    expect(quiet).toBeLessThan(12)
  }
  return trained
}

/** A hundred lives on one goal. Each goal has a file of its own, so the two run side by side. */
export function hundredLives(goal: Goal) {
  let trained = 0
  for (let seed = 1; seed <= 100; seed++) {
    try {
      trained += walk(goal, seed)
    } catch (e) {
      throw new Error(`seed ${seed}: ${(e as Error).message}`)
    }
  }
  expect(trained).toBeGreaterThan(2000)
  expect(['break', 'long_break', 'deload', 'lowerings_again', 'move_up', 'fewer_sets', 'step_back', 'practice'].filter(
    (what) => !met.has(what) && (goal === 'pullup' || what !== 'lowerings_again'))).toEqual([])
}
