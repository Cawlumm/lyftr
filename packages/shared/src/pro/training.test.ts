// What a training review found in "Change this week": coming back after a break, and workouts put
// together. Each case asked too much of somebody before.
import roles from '../utils/starterPlans.json'
import { addDays } from '../utils/dateUtils'
import { activeSessionExercisesForDay } from '../utils/programUtils'
import { day, done, kg, kgGear, lift, MONDAY, program, programDay, realCatalog, sets, times, workout } from './fixtures'
import type { Program, ProgramExercise, Trained, Wish } from './types'
import { activeChange, agreed, awayNow, backDone, changedSession, dated, heldBack, keptWeek, previewWeek, undone, weekBase, type PlanAsk } from './week'

const have = realCatalog()
const real = (name: string) => {
  const found = have.find((e) => e.name === name)
  if (!found) throw new Error(`no ${name} in the list`)
  return found
}
let row = 5000
const l = (name: string, n: number, reps: number, weight: number, extra: Partial<ProgramExercise> = {}): ProgramExercise =>
  lift(real(name), sets(n, reps, kg(weight)), { id: row++, ...extra })
const [SQUAT, BENCH, DEADLIFT, ROW, PUSHUPS] = ['Barbell Squat', 'Barbell Bench Press - Medium Grip', 'Barbell Deadlift', 'Bent Over Barbell Row', 'Pushups']
const heavy = () => program([
  programDay(1, [l(SQUAT, 5, 3, 160), l(BENCH, 5, 3, 110)]),
  programDay(2, [l(DEADLIFT, 5, 1, 200), l(ROW, 4, 5, 90)]),
  programDay(3, [l(SQUAT, 5, 5, 140), l('Standing Military Press', 4, 5, 60)]),
])
const six = () => program([
  programDay(1, [l(BENCH, 4, 8, 90), l('Standing Military Press', 4, 8, 50), l('Triceps Pushdown', 3, 12, 30)]),
  programDay(2, [l(DEADLIFT, 4, 5, 180), l(ROW, 4, 8, 80), l('Barbell Curl', 3, 10, 30)]),
  programDay(3, [l(SQUAT, 4, 6, 140), l('Romanian Deadlift', 4, 8, 130), l('Leg Press', 3, 10, 200)]),
  programDay(4, [l('Incline Dumbbell Press', 4, 8, 32), l('Side Lateral Raise', 3, 12, 10)]),
  programDay(5, [l('Seated Cable Rows', 4, 8, 70), l('Hammer Curls', 3, 10, 14)]),
  programDay(6, [l('Front Barbell Squat', 4, 6, 100), l('Lying Leg Curls', 4, 10, 40)]),
])
const ago = (n: number) => addDays(MONDAY, -n)
/** Every lift of the plan done as planned, `share` of the weight. */
const did = (p: Program, on: string, share = 1, only?: string): Trained => workout(on, p.days.flatMap((d) => d.exercises)
  .filter((x) => !only || x.exercise.name === only)
  .map((x) => done(x.exercise_id, ...times(3, 5, x.sets[0].target_weight * share))))
const ask = (p: Program, wish: Wish, history: Trained[], extra: Partial<PlanAsk> = {}) => previewWeek({
  program: p, wish, history, have, gear: kgGear, today: MONDAY, roles, experience: 'experienced', perWeek: p.days.length, ...extra,
})
const first = (p: Program) => p.days[0].exercises[0].sets
const top = (p: Program) => first(p)[0].target_weight
const agree = (p: Program, history: Trained[], wish: Wish = {}) => agreed([], ask(p, wish, history), MONDAY, `${MONDAY}T06:00:00.000Z`)
/** What week `n` after agreeing reads, with the days trained in each week before it and what was lifted then. */
const read = (p: Program, changes: ReturnType<typeof agree>, n: number, trained: string[], history = trained.map((d) => did(p, d))) =>
  keptWeek(p, heldBack(p, dated(changes, trained, day(n), p), history, kgGear), new Set(), kgGear, day(n))
const week = (n: number, ...days: number[]) => days.map((d) => day(n, d))

describe('a break ends when its easier weeks are done', () => {
  it('is not forgotten after one easy workout and another pause', () => {
    for (const pause of [14, 28]) {
      const p = heavy()
      const base = weekBase(p, [did(p, ago(pause + 182)), did(p, ago(pause), 0.7)], kgGear, MONDAY)
      expect(base.back).toMatchObject({ away: 182, week: 0 })
      expect(top(base.program)).toBeLessThan(kg(100))
    }
  })

  it('is over for somebody who trained through it, agreed to or not', () => {
    const p = heavy()
    const since = [0, 1, 2, 3].flatMap((n) => week(n - 4, 0, 2, 4)).map((d) => did(p, d, 0.8))
    expect(weekBase(p, [did(p, addDays(day(-4), -182)), ...since], kgGear, MONDAY).back).toBeNull()
  })

  it('starts again after a pause inside it, and no weight goes up', () => {
    const p = heavy()
    const changes = agree(p, [did(p, ago(182))])
    const trained = [...week(0, 0, 2), ...week(1, 0, 2)]
    const [w1, w3, later] = [read(p, changes, 0, []), read(p, changes, 2, trained), read(p, changes, 4, trained)].map((w) => top(w!.program))
    expect(w3).toBeGreaterThan(w1)
    expect(later).toBe(w1)
  })
})

describe('the next easier week is earned', () => {
  const p = heavy()
  const changes = agree(p, [did(p, ago(182))])
  it('stays the same while nobody trains', () => {
    const w1 = top(read(p, changes, 0, [])!.program)
    for (let n = 1; n < 10; n++) expect(top(read(p, changes, n, [])!.program)).toBe(w1)
  })

  it('comes after two workouts, in one week or in two', () => {
    const at = (n: number, trained: string[]) => read(p, changes, n, trained)?.change.back?.week
    expect(at(1, week(0, 0))).toBe(0)
    expect(at(1, week(0, 0, 2))).toBe(1)
    expect(at(2, [...week(0, 0), ...week(1, 0)])).toBe(1)
  })

  it('takes one workout where the plan has one day', () => {
    const one = program([programDay(1, [l(SQUAT, 5, 3, 160)])])
    expect(read(one, agree(one, [did(one, ago(182))]), 1, week(0, 0))!.change.back!.week).toBe(1)
  })

  it('ends in the plan as it was, four easier weeks at most', () => {
    const trained = Array.from({ length: 6 }, (_, n) => week(n, 0, 2)).flat()
    for (const away of [14, 28, 70, 182, 364]) expect(read(p, agree(p, [did(p, ago(away))]), 4, trained)).toBeNull()
  })

  it('makes room for a longer break: this way back is over', () => {
    const short = agree(p, [did(p, ago(30))])
    expect(read(p, short, 5, [])).not.toBeNull()
    expect(read(p, short, 8, [])).toBeNull()
  })

  it('is gone in every later week after Undo', () => {
    const after = undone(changes, day(1))
    for (let n = 2; n < 9; n++) expect(read(p, after, n, week(0, 0, 2))).toBeNull()
  })
})

it('gives the shares and sets that were settled on', () => {
  const p = program([programDay(1, [l(BENCH, 4, 8, 100)]), programDay(2, [l(ROW, 4, 8, 100)])])
  const trained = Array.from({ length: 6 }, (_, n) => week(n, 0, 2)).flat()
  const weeks = (away: number) => {
    const changes = agree(p, [did(p, ago(away))])
    return [0, 1, 2, 3].flatMap((n) => {
      const w = read(p, changes, n, trained)
      return w ? [[Math.round(top(w.program) / kg(1)), first(w.program).length]] : []
    })
  }
  expect(weeks(21)).toEqual([[90, 2]])
  expect(weeks(40)).toEqual([[90, 2], [95, 4]])
  expect(weeks(120)).toEqual([[75, 2], [80, 2], [88, 4], [95, 4]])
  expect(weeks(200)).toEqual([[60, 2], [70, 2], [80, 4], [90, 4]])
})

describe('the plan’s weight is earned back', () => {
  const p = program([programDay(1, [l(SQUAT, 5, 3, 160), l(BENCH, 5, 3, 110)]), programDay(2, [l(DEADLIFT, 5, 1, 200)])])
  const trained = Array.from({ length: 5 }, (_, n) => week(n, 0, 2)).flat()
  const at = (w: ReturnType<typeof read>, name: string) => Math.max(...w!.program.days.flatMap((d) => d.exercises).filter((x) => x.exercise.name === name).map((x) => x.sets[0].target_weight))

  it('stays on the last easier weight for a lift not done at it, and only for that lift', () => {
    for (const away of [21, 40, 182]) {
      const changes = agree(p, [did(p, ago(away))])
      const light = trained.flatMap((d) => [did(p, d, 0.5, SQUAT), did(p, d, 1, BENCH), did(p, d, 1, DEADLIFT)])
      const last = away === 21 ? 0 : away === 40 ? 1 : 3
      const easy = at(read(p, changes, last, trained.slice(0, last * 2)), SQUAT)
      for (const n of [4, 5]) {
        const now = read(p, changes, n, trained, light)
        expect(at(now, SQUAT)).toBe(easy)
        expect([at(now, BENCH), at(now, DEADLIFT)]).toEqual([kg(110), kg(200)])
      }
    }
  })

  it('goes with what was done since, and gives the plan back once its last easier weight was', () => {
    // Before the break it was 100 where the plan says 160.
    const changes = agree(p, Array.from({ length: 12 }, (_, i) => did(p, ago(182 + (11 - i) * 3), 100 / 160)))
    const after = (weight: number) => at(read(p, changes, 5, trained, trained.map((d) => did(p, d, weight / 160, SQUAT))), SQUAT) / kg(1)
    expect(after(90)).toBeCloseTo(90)
    expect(after(110)).toBeCloseTo(110)
    expect(after(145)).toBeCloseTo(160)
  })

  it('has all the plan’s sets again', () => {
    const now = read(p, agree(p, [did(p, ago(21))]), 3, trained, [])
    expect(first(now!.program)).toHaveLength(5)
  })

  it('keeps the lighter weight when the week is changed again', () => {
    const held = agree(p, [did(p, ago(182))])
    const today = day(5)
    const history = [did(p, ago(182)), ...trained.map((d) => did(p, d, 0.5))]
    const [lower, plan] = [history, [did(p, ago(182)), ...trained.map((d) => did(p, d))]].map((h) =>
      Math.max(...ask(p, { minutes: 60 }, h, { held, today }).days.flatMap((d) => d.exercises).filter((x) => x.exercise.name === SQUAT).map((x) => x.sets[0].target_weight)))
    expect(lower).toBeCloseTo(kg(145), 0)
    expect(plan).toBeCloseTo(kg(160), 0)
  })

  it('is over for good once every lift is back, whatever is lifted later', () => {
    const held = agree(p, [did(p, ago(182))])
    const done = backDone(held, day(4))
    expect(activeChange(dated(done, trained, day(6), p), day(6))).toBeNull()
  })
})

it('goes from three workouts to four before a plan of six, after two weeks away', () => {
  const p = six()
  const history = [did(p, ago(21))]
  const changes = agree(p, history)
  const trained = [...week(0, 0, 2, 4), ...week(1, 0, 2, 4)]
  const [one, two, three] = [0, 1, 2].map((n) => read(p, changes, n, trained))
  expect([one!.change.week_days, two!.change.week_days]).toEqual([3, 4])
  expect(three).toBeNull()
  expect(first(two!.program)).toEqual(first(p))
  expect(ask(p, {}, history).more).toBe(1)
  // Four workouts a week need no week in between.
  expect(ask(p, {}, history, { perWeek: 4 }).more).toBe(0)
  // And what was not done at its weight is no heavier in that week.
  const light = trained.map((d) => did(p, d, 0.5))
  expect(top(read(p, changes, 1, trained, light)!.program)).toBe(top(one!.program))
  expect(read(p, changes, 1, trained, light)!.change.week_days).toBe(4)
})

describe('a year away or more', () => {
  const p = heavy()
  const history = [did(p, ago(730))]
  const changes = agree(p, history)
  const trained = Array.from({ length: 12 }, (_, n) => week(n, 0, 2)).flat()

  it('never brings an old weight back, not after the easier weeks either', () => {
    expect(first(read(p, changes, 0, [])!.program)).toHaveLength(3)
    for (let n = 0; n < 12; n++) {
      const lifts = read(p, changes, n, trained)!.program.days.flatMap((d) => d.exercises)
      expect(lifts.flatMap((x) => x.sets).every((s) => s.target_weight === 0 && s.target_reps >= 8)).toBe(true)
    }
    expect(changes[0].days[0].why.some((r) => r.code === 'start_light')).toBe(true)
  })

  it('fills in nothing from before, and what was done since', () => {
    const [d] = changes[0].days
    const last = (on: string) => ({ [real(SQUAT).id]: { exercise_id: real(SQUAT).id, started_at: `${on}T10:00:00Z`, tz_offset_minutes: 0, sets: [{ reps: 8, weight: kg(60), duration: 0, distance: 0 }] } })
    const start = (on: string) => changedSession(d, activeSessionExercisesForDay(d), last(on), kgGear)[0].sets[0].actual_weight
    expect(start(ago(730))).toBe(0)
    expect(start(day(0, 1))).toBe(kg(60))
  })
})

it('asks no set of fewer than five in the first two weeks back, at a weight that allows it', () => {
  const p = heavy()
  const changes = agree(p, [did(p, ago(90))])
  for (const n of [0, 1]) {
    const lifts = read(p, changes, n, week(0, 0, 2))!.program.days.flatMap((d) => d.exercises)
    for (const s of lifts.flatMap((x) => x.sets)) expect(s.target_reps).toBeGreaterThanOrEqual(5)
    // A single of 200 is no set of five at 150.
    const dead = lifts.find((x) => x.exercise.name === DEADLIFT)!
    expect(dead.sets[0].target_weight).toBeLessThan(kg(n ? 145 : 135))
  }
})

describe('workouts put together', () => {
  const recent = (p: Program) => [did(p, ago(3))]
  const merged = (p: Program, days: number) => ask(p, { days }, recent(p)).days.filter((d) => d.once)
  const legs = ['Barbell Deadlift', 'Romanian Deadlift', SQUAT, 'Front Barbell Squat', 'Leg Press']
  const hinges = legs.slice(0, 2)

  it('hold five lifts and sixteen sets, and no two hinges', () => {
    for (const p of [six(), heavy()]) for (const days of [1, 2]) for (const d of merged(p, days)) {
      const names = d.exercises.map((x) => x.exercise.name)
      expect(d.exercises.length).toBeLessThanOrEqual(5)
      expect(d.exercises.reduce((n, x) => n + x.sets.length, 0)).toBeLessThanOrEqual(16)
      expect(names.filter((n) => hinges.includes(n)).length).toBeLessThan(2)
      expect(names.filter((n) => legs.includes(n)).length).toBeLessThan(3)
    }
  })

  it('ask the second heavy leg lift for two sets, a fifth lighter', () => {
    const p = six()
    const [d] = merged(p, 1)
    const [one, two] = d.exercises.filter((x) => legs.includes(x.exercise.name))
    const planned = (x: ProgramExercise) => p.days.flatMap((y) => y.exercises).find((y) => y.id === x.id)!.sets
    expect(one.sets[0].target_weight).toBe(planned(one)[0].target_weight)
    expect(two.sets).toHaveLength(2)
    expect(two.sets[0].target_weight / planned(two)[0].target_weight).toBeCloseTo(0.8, 1)
    expect(d.why.some((r) => r.code === 'second' && r.exercise_id === two.exercise_id)).toBe(true)
  })
})

it('takes the week back up a workout or two at a time', () => {
  const p = six()
  const changes = agree(p, [did(p, ago(70))])
  const trained = [...week(0, 0, 2), ...week(1, 0, 2)]
  expect([0, 1, 2].map((n) => read(p, changes, n, trained)!.change.week_days)).toEqual([3, 4, undefined])
  const preview = ask(p, {}, [did(p, ago(70))])
  expect([preview.left, preview.now, preview.more]).toEqual([3, 3, 3])
})

describe('a break is one from the lifts of this plan', () => {
  it('push-ups for a goal do not hide it', () => {
    const p = heavy()
    const goal = Array.from({ length: 45 }, (_, i) => workout(ago(181 - i * 4), [done(real(PUSHUPS).id, ...times(3, 8, 0))], { program_id: null, program_day_id: null }))
    const base = weekBase(p, [did(p, ago(182)), ...goal], kgGear, MONDAY)
    expect(base.back?.away).toBe(182)
    expect(top(base.program)).toBeLessThan(kg(100))
  })

  it('one lift left out alone comes back by itself, and the others stay', () => {
    const p = heavy()
    const others = Array.from({ length: 60 }, (_, i) => did(p, ago(181 - i * 3), 1, BENCH))
    const history = [did(p, ago(182)), ...others]
    const { program: now, back } = weekBase(p, history, kgGear, MONDAY)
    expect(back).toMatchObject({ away: 182, lifts: true })
    expect(top(now)).toBeLessThan(kg(100))
    expect(now.days[0].exercises[1]).toEqual(p.days[0].exercises[1])
    // It comes back week by week too, and no week is cut short for it.
    const changes = agree(p, history)
    const [a, b] = [0, 1].map((n) => read(p, changes, n, week(0, 0, 2))!)
    expect(top(b.program)).toBeGreaterThan(top(a.program))
    expect(a.change.week_days).toBeUndefined()
  })

  it('a lift that comes round every other week is not left out', () => {
    const p = six()
    const history = Array.from({ length: 12 }, (_, i) => p.days[i % 6]).map((d, i) =>
      workout(ago(28 - Math.floor(i * 7 / 3)), d.exercises.map((x) => done(x.exercise_id, ...times(4, 8, x.sets[0].target_weight))), { program_day_id: d.id }))
    expect(weekBase(p, history, kgGear, MONDAY, { perWeek: 3 }).back).toBeNull()
  })
})

it('offers the easier start after fourteen days without the plan, until the first workout', () => {
  const p = heavy()
  expect(awayNow(p, [ago(13)], MONDAY)).toBeNull()
  expect(awayNow(p, [ago(14)], MONDAY)).toMatchObject({ away: 14 })
  expect(awayNow(p, [ago(90), MONDAY], MONDAY)).toBeNull()
  expect(awayNow(p, [], MONDAY)).toBeNull()
})

describe('another place', () => {
  it('puts the hands of a beginner higher than the floor', () => {
    const push = (experience?: string) => ask(heavy(), { place: [] }, [], { experience }).days[0].exercises[1]
    for (const e of ['new', undefined]) {
      expect(push(e).exercise.name).toBe('Incline Push-Up')
      expect(push(e).sets.map((s) => s.target_reps)).toEqual([8, 8, 8])
    }
    expect(push('experienced').exercise.name).toBe(PUSHUPS)
  })

  it('asks three sets of eight to twelve of a lift nobody knows yet, and says to start light', () => {
    const { days } = ask(heavy(), { place: ['dumbbell', 'bench'] }, [])
    for (const x of days.flatMap((d) => d.exercises)) {
      expect(x.sets.length).toBeLessThanOrEqual(3)
      for (const s of x.sets) expect(s.target_reps >= 8 && s.target_reps <= 12).toBe(true)
    }
    expect(days[0].why.filter((r) => r.code === 'start_light')).toHaveLength(2)
  })
})

describe('less time', () => {
  it('counts the lighter sets before the first heavy lift', () => {
    const p = program([programDay(1, [l(SQUAT, 5, 3, 160)])])
    const bare = program([programDay(1, [l(PUSHUPS, 5, 8, 0)])])
    const minutes = (x: Program) => ask(x, { minutes: 60 }, []).days[0].minutes!
    expect(minutes(p) - minutes(bare)).toBe(5)
  })

  it('does no two heavy lifts in turns, and leaves a minute before the bar again', () => {
    const pairs = (reps: number) => {
      const p = program([programDay(1, [l(BENCH, 3, reps, 80, { rest_seconds: 45 }), l(ROW, 3, reps, 80, { rest_seconds: 45 })])])
      return ask(p, { minutes: 10 }, []).days[0].exercises.filter((x) => x.superset_group != null)
    }
    expect(pairs(5)).toHaveLength(0)
    expect(pairs(8).map((x) => x.rest_seconds)).toEqual([60, 60])
  })
})
