// What the rules promise, held for many made-up plans and places over the exercise list the app
// carries. No coach has read them; each is the careful side.

import { addDays } from '../utils/dateUtils'
import roles from '../utils/starterPlans.json'
import type { Exercise, Program, ProgramExercise } from '../types'
import { halfOf, noteTargets, startRun, thisWeek } from './ahead'
import { changeWeek, keepChange, type Wish } from './different'
import { deepFreeze, done, kg, kgGear, lift, MONDAY, program, programDay, random, realCatalog, sets, times, workout } from './fixtures'
import { liftKey, type Ahead, type Trained } from './types'

const catalog = realCatalog()
const byName = new Map(catalog.map((e) => [e.name.toLowerCase(), e]))
const picks = Object.values(roles.picks).flatMap((p) => {
  const found = byName.get(p.name.toLowerCase())
  return found ? [found] : []
})
const awkward = catalog.filter((e) => /handstand|pull-?up|chin-up|jump|\bdips?\b|bench|incline|inverted row|hanging/i.test(e.name) && e.category === 'strength')
const strength = catalog.filter((e) => e.category !== 'stretching')
const PLACES = ['barbell', 'dumbbell', 'machine', 'cable', 'kettlebells', 'bands', 'exercise-ball', 'bench', 'pull-up-bar', 'dip-bars']
const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1)

function scene(seed: number) {
  const r = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]
  const int = (from: number, to: number) => from + Math.floor(r() * (to - from + 1))
  const someExercise = () => pick(r() < 0.6 ? picks : r() < 0.5 ? awkward : strength)
  const weightOf = (e: Exercise) => (['body-only', 'bands', 'none'].includes(e.equipment) ? 0 : kg(int(8, 60) * 2.5))
  const make = (e: Exercise) => lift(e, e.tracking_type === 'time'
    ? sets(int(1, 4), 0, 0, { target_duration: int(2, 14) * 5 })
    : sets(int(1, 5), int(3, 12), e.tracking_type === 'distance_time' ? 0 : weightOf(e)))
  const days = Array.from({ length: int(1, 5) }, (_, d) => {
    const own = new Map(Array.from({ length: int(2, 6) }, someExercise).map((e) => [e.id, e]))
    return programDay(d + 1, [...own.values()].map((e, i) => ({ ...make(e), id: d * 100 + i + 1 })))
  })
  return { r, pick, int, p: program(days) }
}

/** What was done of a lift: the sets given, at the weight and repetitions given. */
const logged = (l: ProgramExercise, count: number, reps: number, weight: number) => {
  const made = done(l.exercise_id, ...times(Math.max(1, count), Math.max(1, reps), weight))
  return l.exercise.tracking_type === 'time' ? { ...made, sets: made.sets.map((s) => ({ ...s, reps: 0, duration: Math.max(1, reps) })) } : made
}
const amount = (s: { target_reps: number; target_duration?: number }) => s.target_duration || s.target_reps

/** Every day of a plan, done `over` times what it says, on the day given. */
const doneAsPlanned = (p: Program, on: string, over: number): Trained[] => p.days.map((d) =>
  workout(on, d.exercises.map((l) => logged(l, l.sets.length, Math.round(amount(l.sets[0]) * over), l.sets[0].target_weight)), { program_day_id: d.id }))

const ahead = (p: Program): Ahead => ({ v: 1, run: startRun(p, MONDAY, { weeks: 8 }), change: null })

describe('another place, over many plans', () => {
  const UNSAFE = /handstand|jump|bound|\bhops?\b|muscle up/i
  const HARD = /pull-?ups?\b|pullups?\b|\bchin|\bdips?\b/i

  it('offers only what is there, and never the unsafe, or says missing', () => {
    let swapped = 0
    let missing = 0
    for (const seed of SEEDS) {
      const s = scene(seed)
      const place = PLACES.filter(() => s.r() < 0.4)
      const experience = s.pick(['new', 'some', 'experienced', undefined])
      const upTo = s.r() < 0.5 ? { dumbbell: kg(s.int(5, 30)), kettlebells: kg(16) } : undefined
      const out = changeWeek(deepFreeze(s.p), { place, upTo }, [], catalog, MONDAY, roles, experience)
      for (const [i, d] of out.entries()) {
        const planned = s.p.days[i].exercises
        expect(d.exercises.length + (d.missing?.length ?? 0)).toBe(planned.length)
        missing += d.missing?.length ?? 0
        for (const l of d.exercises) {
          const name = l.exercise.name
          const equipment = l.exercise.equipment
          const stays = l.id != null
          const bad: string[] = []
          if (!['body-only', 'none'].includes(equipment) && !place.includes(equipment)) bad.push(equipment)
          if (/pull-?up|pullup|chin-up|hanging|inverted row/i.test(name) && !/bench/i.test(name) && !place.includes('pull-up-bar')) bad.push('no bar')
          // A machine brings its own seat and bench, unless it is only the Smith machine's bar.
          const station = equipment === 'machine' && !/smith/i.test(name)
          if (/bench|incline|decline/i.test(name) && !station && !/floor|no .*bench|\bdips?\b|incline push-up/i.test(name) && !place.includes('bench')) bad.push('no bench')
          if (!stays) {
            swapped++
            if (!picks.some((e) => e.id === l.exercise_id) && !/^incline push-up/i.test(name)) bad.push('not on the checked list')
            if (UNSAFE.test(name) || (experience !== 'experienced' && HARD.test(name))) bad.push('unsafe')
            if (l.sets.some((x) => x.target_weight !== 0)) bad.push('a weight nobody lifted')
          }
          const cap = upTo?.[equipment as 'dumbbell']
          if (cap && (l.sets.some((x) => x.target_weight > cap) || (!stays && l.most !== cap))) bad.push('heavier than there is')
          expect({ seed, name, bad }).toEqual({ seed, name, bad: [] })
        }
      }
    }
    expect(swapped).toBeGreaterThan(100)
    expect(missing).toBeGreaterThan(100)
  })
})

describe('every wish, over many plans', () => {
  it('never gives a lift more sets than planned, and says whether it was met', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const wish: Wish = {
        ...(s.r() < 0.4 && { place: PLACES.filter(() => s.r() < 0.6) }),
        ...(s.r() < 0.7 && { days: s.int(1, 4) }),
        ...(s.r() < 0.6 && { minutes: s.pick([10, 20, 30, 45]) }),
      }
      const most = new Map<number, number>()
      for (const l of s.p.days.flatMap((d) => d.exercises)) most.set(l.id!, l.sets.length)
      for (const d of changeWeek(deepFreeze(s.p), wish, [], catalog, MONDAY, roles)) {
        for (const l of d.exercises) if (l.id != null) expect(l.sets.length).toBeLessThanOrEqual(most.get(l.id)!)
        expect(d.startable).toBe(d.exercises.length > 0)
        const long = wish.minutes != null && d.minutes! > wish.minutes
        if (long || d.missing) expect({ seed, met: d.met }).toEqual({ seed, met: false })
      }
    }
  })
})

describe('after a break, over many plans', () => {
  it('asks half the sets or fewer of every lift, and no more weight', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const away = s.pick([14, 20, 28, 45, 69, 70, 100, 400])
      // Some lifts have a past and some none.
      const history = doneAsPlanned(s.p, MONDAY, 1).filter(() => s.r() < 0.8)
      if (!history.length) continue
      const week = thisWeek(deepFreeze(s.p), deepFreeze(ahead(s.p)), deepFreeze(history), kgGear, addDays(MONDAY, away))
      week.days.forEach((d, di) => d.exercises.forEach((l, li) => {
        const planned = s.p.days[di].exercises[li]
        expect(l.sets.length).toBeLessThanOrEqual(halfOf(planned.sets.length))
        for (const x of l.sets) expect(x.target_weight).toBeLessThanOrEqual(planned.sets[0].target_weight + 0.05)
      }))
    }
  })

  it('never asks more than what was missed on the way back', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const p = { ...s.p, days: s.p.days.slice(0, 1) }
      const a = ahead(p)
      const away = s.pick([14, 28, 35, 69, 70, 200])
      const history = [...doneAsPlanned(p, MONDAY, 1), ...doneAsPlanned(p, addDays(MONDAY, 2), 1)]
      const back = addDays(MONDAY, 2 + away)
      const ceiling = new Map<string, number>()
      // Every workout on the way back misses what was asked.
      for (let on = 0; on <= 28; on += s.int(2, 8)) {
        const today = addDays(back, on)
        const week = thisWeek(p, a, history, kgGear, today)
        const lifts = week.days[0].exercises
        for (const [i, l] of lifts.entries()) {
          const top = Math.max(...l.sets.map((x) => x.target_weight))
          const key = liftKey(p.days[0].exercises[i])
          const before = ceiling.get(key)
          if (before != null) expect({ seed, on, over: Math.max(0, top - before - 0.05) }).toEqual({ seed, on, over: 0 })
          else ceiling.set(key, top)
        }
        history.push(workout(today, lifts.map((l) => logged(l, l.sets.length, amount(l.sets[0]) - 2, l.sets[0].target_weight)), { program_day_id: 1 }))
      }
    }
  })
})

describe('what a person lowers by hand, over many plans', () => {
  it('wins at once, saved or not', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const a = ahead(s.p)
      const history = [-3, 0, 7, 9].flatMap((on) => doneAsPlanned(s.p, addDays(MONDAY, on), s.pick([1, 1.2, 1.5])))
      const lower: Program = { ...s.p, days: s.p.days.map((d) => ({ ...d, exercises: d.exercises.map((l) => ({
        ...l,
        sets: l.sets.map((x) => ({
          ...x,
          target_weight: x.target_weight ? Math.max(kg(2.5), x.target_weight - kg(10)) : 0,
          target_reps: x.target_reps ? Math.max(1, x.target_reps - 3) : x.target_reps,
          ...(x.target_duration && { target_duration: Math.max(5, x.target_duration - 10) }),
        })),
      })) })) }
      const today = addDays(MONDAY, 10)
      const saved = { ...a, run: noteTargets(lower, a.run!, history, today) }
      for (const read of [a, saved]) {
        thisWeek(deepFreeze(lower), deepFreeze(read), history, kgGear, today).days.forEach((d, di) => d.exercises.forEach((l, li) => {
          const target = lower.days[di].exercises[li].sets[0]
          if (l.exercise.tracking_type === 'distance_time') return
          for (const x of l.sets) {
            const over = { weight: Math.max(0, x.target_weight - target.target_weight - 0.05), amount: Math.max(0, amount(x) - amount(target)) }
            expect({ seed, id: l.id, over }).toEqual({ seed, id: l.id, over: { weight: 0, amount: 0 } })
          }
        }))
      }
    }
  })
})

describe('a kept change during a run, over many plans', () => {
  it('only ever takes away from what was agreed', () => {
    for (const seed of SEEDS) {
      const s = scene(seed)
      const history = doneAsPlanned(s.p, MONDAY, 1)
      const wish: Wish = { days: s.int(1, 3), ...(s.r() < 0.5 && { minutes: 30 }) }
      const agreed = changeWeek(s.p, wish, history, catalog, addDays(MONDAY, 1), roles)
      const change = keepChange(agreed, wish, addDays(MONDAY, 1), addDays(MONDAY, 25))
      const later = [...history, ...doneAsPlanned(s.p, addDays(MONDAY, 2), s.pick([0.5, 1, 2]))]
      const week = thisWeek(deepFreeze(s.p), deepFreeze({ ...ahead(s.p), change }), later, kgGear, addDays(MONDAY, s.pick([3, 9, 24])))
      for (const d of week.days) {
        const was = agreed.find((x) => x.id === d.id)
        if (!was) continue
        for (const l of d.exercises) {
          const shown = was.exercises.find((x) => liftKey(x) === liftKey(l))!
          expect(l.sets.length).toBeLessThanOrEqual(shown.sets.length)
          const heaviest = Math.max(...shown.sets.map((x) => x.target_weight))
          for (const x of l.sets) expect(x.target_weight).toBeLessThanOrEqual(heaviest + 0.05)
        }
      }
    }
  })
})
