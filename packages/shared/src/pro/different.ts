// "This week is different" (plan section 3.4): another place, fewer days, less time, always in that
// order. Hand in the program with this week's days (`{ ...program, days: thisWeek(...).days }`).
// The result is kept as shown, so a later app version cannot change a week somebody agreed to.

import type { Exercise, ProgramSet } from '../types'
import { addDays, workoutDay } from '../utils/dateUtils'
import { planSeconds } from '../utils/planMinutes'
import { workoutDays } from '../utils/programUtils'
import type { RolePick, Roles } from '../utils/roles'
import { groupOf, normaliseSupersets, pairWith } from '../utils/supersets'
import { setInputs, trackingTypeOf } from '../utils/trackingType'
import { weekStartOf } from '../utils/weekPlan'
import { bare, canDo, englishName, mayOffer } from './gear'
import { ownPace } from './pace'
import { keepHeaviest, lighter } from './step'
import {
  keyOf, liftKey, type Ahead, type Gear, type Change, type ChangedDay, type ChangedLift, type Program, type ProgramDay, type ProgramExercise,
  type Reason, type ReasonCode, type Trained, type Values, type Wish, type WishKind,
} from './types'

export type { Wish }

export const LONGEST_CHANGE_DAYS = 28
const SETS_A_WEEK = 4
const LIGHT_REPS = 10
// Coming down to a lighter load, repetitions go up by this much at most, and never past the second.
const MORE_REPS = 5
const MOST_REPS = 15
// A lift nobody knows the weight of yet: a few easy sets, whatever the plan asks of the one it is for.
const NEW_SETS = 3
const NEW_REPS = { least: 8, most: 12 }
// What one workout may hold when days are put together, and a second heavy leg lift in it.
const MOST_LIFTS = 5
const MOST_SETS = 16
const SECOND = { sets: 2, share: 0.8 }
// The lighter sets before the first heavy lift. A workout holds them and a plan does not say them.
const WARM_UP_SECONDS = 300
// Two lifts in turns: not with heavy low repetitions, and never straight back under a bar.
const LEAST_PAIR_REPS = 6
const LEAST_PAIR_REST = 60

export type Group = 'legs' | 'push' | 'pull'
const MUSCLES: Record<Group, readonly string[]> = {
  legs: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'legs', 'lower-back'],
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['lats', 'middle-back', 'back', 'traps', 'biceps'],
}
const GROUPS = Object.keys(MUSCLES) as Group[]
export const groupOfMuscle = (muscle: string | undefined): Group | null =>
  GROUPS.find((g) => MUSCLES[g].includes((muscle ?? '').toLowerCase().replace(/ /g, '-'))) ?? null

// The list files the back of the shoulder under shoulders, but it is pulled: such a lift is no
// pressing, and no press stands in for it.
const PULLED = /rear delt|reverse .*fly|face pull|pull[- ]?apart|back fly/
const groupOfExercise = (e: Exercise | undefined): Group | null =>
  (e && PULLED.test(englishName(e)) ? 'pull' : groupOfMuscle(e?.muscle_group))
export const groupOfLift = (l: ProgramExercise): Group | null => groupOfExercise(l.exercise)

const SMALL = ['biceps', 'triceps', 'forearms', 'calves', 'abdominals', 'abductors', 'adductors', 'neck', 'traps']
const isSmall = (l: ProgramExercise) => SMALL.includes(l.exercise?.muscle_group) || PULLED.test(l.exercise ? englishName(l.exercise) : '')

const counts = (e: Exercise) => (setInputs(trackingTypeOf(e)).reps ? 'reps' : setInputs(trackingTypeOf(e)).distance ? 'distance' : 'time')

/** The starter plan's tables as this file asks them. */
function tables(roles: Roles) {
  const bySlug = Object.entries(roles.picks)
  const slugs = new Map(bySlug.map(([slug, p]) => [p.name.toLowerCase(), slug]))
  const slugOf = (e: Exercise) => slugs.get(englishName(e)) ?? slugs.get(e.name.toLowerCase())
  const slotsOf = (slug: string | undefined) => Object.entries(roles.slots)
    .filter(([, slot]) => slug != null && slot.trained.some((g) => g.includes(slug)))
  const compound = (e: Exercise) => slotsOf(slugOf(e)).some(([, slot]) => slot.compound)
  /** The heavy movement a lift is, where it is one that two of in a workout are too many. */
  const heavy = (e: Exercise | undefined) => (e ? slotsOf(slugOf(e)).map(([name]) => name).find((name) => name === 'squat' || name === 'hinge') : undefined)
  return { slugOf, slotsOf, compound, heavy, pickOf: (e: Exercise): RolePick | undefined => roles.picks[slugOf(e) ?? ''] }
}
type Tables = ReturnType<typeof tables>

/** Big compound lifts first, small ones last. */
const rankOf = (l: ProgramExercise, T: Tables): number => (isSmall(l) ? 2 : T.compound(l.exercise) ? 0 : 1)

// Names that are one movement done another way: a grip, a stance or another thing in the hands. Read off
// the English name, first that fits. Anything else is a movement of its own.
const MOVEMENTS: readonly [RegExp, string][] = [
  [/push[- ]?ups?\b/, 'push-up'],
  [/pull[- ]?ups?\b|chin[- ]?up|pulldown|incline pushdown|high row/, 'pull-down'],
  [/rear delt|reverse.*fly|back fly|pull[- ]?apart|face pull/, 'rear fly'],
  [/upright row/, 'upright row'],
  [/one[- ]arm (dumbbell|kettlebell) row/, 'one-arm row'],
  [/bent[- ]over.* row|(alternating|two-arm) kettlebell row/, 'bent-over row'],
  [/seated.* row/, 'seated row'],
  [/incline.*press/, 'incline press'],
  [/(bench|chest|floor) press/, 'flat press'],
  [/(shoulder|military|arnold|overhead) press|dumbbell press$|kettlebell seated press|kettlebell (military )?press/, 'overhead press'],
  [/split squat|lunge/, 'lunge'],
  [/squat/, 'squat'],
  [/deadlift|good morning/, 'deadlift'],
  [/bridge|hip thrust/, 'bridge'],
  [/leg curl/, 'leg curl'],
  [/curl/, 'curl'],
  [/triceps?\b|skullcrusher/, 'triceps'],
  [/lateral raise|deltoid raise/, 'lateral raise'],
  [/calf raise/, 'calf raise'],
  [/crunch|sit-up/, 'crunch'],
]
/** Two of one movement in a workout are one too many where one of them was put in for another. */
export const movementOf = (e: Exercise): string => {
  const name = englishName(e).toLowerCase()
  return MOVEMENTS.find(([is]) => is.test(name))?.[1] ?? name
}

/** What may stand in for an exercise: only the starter plan's own picks, first those of its role,
 *  else those of its muscle. Never anything else from the list. */
function standIn(was: Exercise, there: { exercise: Exercise; slug: string }[], roles: Roles, T: Tables): Exercise | undefined {
  const bySlug = new Map(there.map((t) => [t.slug, t.exercise]))
  for (const [, slot] of T.slotsOf(T.slugOf(was))) {
    for (const group of slot.trained) {
      const found = group.map((slug) => bySlug.get(slug)).find((e) => e)
      if (found) return found
    }
  }
  const muscle = there.filter((t) => t.exercise.muscle_group === was.muscle_group && groupOfExercise(t.exercise) === groupOfExercise(was)
    && !T.slotsOf(t.slug).some(([name]) => name === 'finisher') && T.slotsOf(t.slug).length > 0)
  const big = !SMALL.includes(was.muscle_group)
  return (muscle.find((t) => T.compound(t.exercise) === big) ?? muscle[0])?.exercise
}

const note = (lift: ProgramExercise, code: ReasonCode, from?: Values, to?: Values): Reason =>
  ({ code, lift: liftKey(lift), exercise_id: lift.exercise_id, ...(from && { from }), ...(to && { to }) })

/** More repetitions for a lighter weight, held well short of a different kind of training. */
function moreReps(reps: number, from: number, to: number, max: number | undefined): number {
  const same = Math.round(30 * ((from / to) * (1 + reps / 30) - 1))
  const more = Math.max(reps, Math.min(reps + MORE_REPS, MOST_REPS, same))
  return Math.max(reps, Math.min(more, max ?? more))
}

/** A lift that stays, with its weight brought down to what there is. */
function capped(lift: ProgramExercise, upTo: number | undefined, max: number | undefined): { lift: ChangedLift; why?: Reason } {
  const sets = lift.sets ?? []
  if (upTo == null || !sets.some((s) => s.target_weight > upTo)) return { lift }
  const next = sets.map((s) => {
    if (!(s.target_weight > upTo)) return s
    const { suggested_reps: _, suggested_weight: __, suggested_is_pr: ___, ...set } = s
    return { ...set, target_weight: upTo, target_reps: s.target_reps ? moreReps(s.target_reps, s.target_weight, upTo, max) : s.target_reps }
  })
  const top = (list: ProgramSet[]) => list.reduce((a, b) => (b.target_weight > a.target_weight ? b : a))
  const values = (s: ProgramSet) => ({ weight: s.target_weight, reps: s.target_reps })
  return { lift: { ...lift, sets: next, most: upTo, capped: true }, why: note(lift, 'capped', values(top(sets)), values(top(next))) }
}

/** A push-up from the floor, and the same with the hands on a bench, a counter or a step. */
const RAISED: Record<string, string> = {
  pushups: 'incline-push-up', 'push-up-wide': 'incline-push-up-wide', 'push-ups-close-triceps-position': 'incline-push-up-close-grip',
}

/** Every lift whose gear is missing gets another; no weight comes along. */
function atPlace(
  day: ProgramDay, wish: Wish, have: readonly Exercise[], logged: Set<number>, roles: Roles, T: Tables, experience: string | undefined,
): { day: ProgramDay; missing: NonNullable<ChangedDay['missing']>; why: Reason[] } {
  const lifts = day.exercises ?? []
  const place = wish.place!
  const here = (e: Exercise) => canDo(e, T.pickOf(e), place)
  const taken = new Set(lifts.filter((l) => here(l.exercise)).map((l) => l.exercise_id))
  const missing: NonNullable<ChangedDay['missing']> = []
  const why: Reason[] = []
  // In the tables' order, so two phones choose alike; what was logged before goes first.
  const byName = new Map(have.filter((e) => !e.is_custom && !e.archived).map((e) => [englishName(e), e]))
  const known = Object.entries(roles.picks).flatMap(([slug, pick]) => {
    const exercise = byName.get(pick.name.toLowerCase())
    return exercise && here(exercise) && mayOffer(exercise, pick, experience) ? [{ exercise, slug }] : []
  }).sort((a, b) => Number(logged.has(b.exercise.id)) - Number(logged.has(a.exercise.id)))
  // The movements the day has: what is put in is none of them.
  const moves = new Set(lifts.filter((l) => here(l.exercise)).map((l) => movementOf(l.exercise)))
  const open = (was: Exercise) => known.filter((t) => !taken.has(t.exercise.id) && counts(t.exercise) === counts(was) && !moves.has(movementOf(t.exercise)))
  // A lift that has its own movement here goes first, so that no other takes it from it.
  const like = (l: ProgramExercise) => !here(l.exercise) && known.some((t) => movementOf(t.exercise) === movementOf(l.exercise))
  const at = lifts.map((l, i) => ({ l, i, last: Number(!like(l)) })).sort((a, b) => a.last - b.last || a.i - b.i)
  const made: ProgramExercise[][] = []
  const left: { i: number; lift: ProgramExercise }[] = []
  const reasons: Reason[][] = lifts.map(() => [])
  for (const { l: lift, i } of at) made[i] = ((): ProgramExercise[] => {
    const why = reasons[i]
    const was = lift.exercise
    if (here(was)) {
      const kept = capped(lift, wish.upTo?.[was.equipment], T.pickOf(was)?.max)
      if (kept.why) why.push(kept.why)
      return [kept.lift]
    }
    let found = was.category === 'stretching' ? undefined : standIn(was, open(was), roles, T)
    // The floor is too much for many who start: their hands go on something higher.
    const raised = found && experience !== 'some' && experience !== 'experienced' ? byName.get(roles.picks[RAISED[T.slugOf(found) ?? '']]?.name.toLowerCase()) : undefined
    const easy = !!raised && !taken.has(raised.id) && !moves.has(movementOf(raised))
    if (easy) found = raised
    if (!found) {
      left.push({ i, lift })
      why.push(note(lift, 'missing', { exercise_id: lift.exercise_id }))
      return []
    }
    taken.add(found.id)
    moves.add(movementOf(found))
    const pick = T.pickOf(found)
    const light = bare(found.equipment) || found.equipment === 'bands' || found.equipment === 'exercise-ball'
    const reps = (r: number) => {
      const more = Math.max(r, light ? LIGHT_REPS : Math.min(LIGHT_REPS, r + MORE_REPS), NEW_REPS.least)
      return Math.min(more, NEW_REPS.most, pick?.max ?? more)
    }
    const sets: ProgramSet[] = keepHeaviest(lift.sets ?? [], NEW_SETS).map((s, i) => ({
      set_number: i + 1,
      target_reps: s.target_reps ? (easy ? NEW_REPS.least : reps(s.target_reps)) : s.target_reps,
      target_weight: 0,
      ...(s.target_duration && { target_duration: s.target_duration }),
      ...(s.target_distance && { target_distance: s.target_distance }),
    }))
    const most = wish.upTo?.[found.equipment]
    why.push(note(lift, 'swapped', { exercise_id: lift.exercise_id }, { exercise_id: found.id }))
    if (!light) why.push(note(lift, 'start_light'))
    const stand: ChangedLift = {
      exercise_id: found.id, exercise: found, rest_seconds: lift.rest_seconds, superset_group: lift.superset_group ?? null, notes: '', sets,
      standsFor: liftKey(lift),
      ...(most != null && { most }),
      ...((lift as ChangedLift).light && { light: true as const }),
    }
    return [stand]
  })()
  const next = made.flat()
  missing.push(...left.sort((a, b) => a.i - b.i).map(({ lift }) => ({ exercise_id: lift.exercise_id, muscle: lift.exercise.muscle_group })))
  why.push(...reasons.flat())
  return { day: { ...day, exercises: normaliseSupersets(next) }, missing, why }
}

/** Every workout day in the order they come: those still due in this round, then the next round's. */
function comingDays(program: Program): { due: ProgramDay[]; again: ProgramDay[] } {
  const all = program.days ?? []
  const rotated = [...all.slice(program.current_day_index), ...all.slice(0, program.current_day_index)]
  const done = new Set(program.done_day_ids ?? [])
  const some = (days: ProgramDay[]) => workoutDays({ ...program, days }).filter((d) => d.id != null && (d.exercises ?? []).length > 0)
  return { due: some(rotated).filter((d) => !done.has(d.id!)), again: some(all).filter((d) => done.has(d.id!)) }
}

const setsOf = (lifts: readonly ProgramExercise[], group: Group): number =>
  lifts.filter((l) => groupOfLift(l) === group).reduce((n, l) => n + (l.sets ?? []).length, 0)

/** Fewer workouts that still hold legs, push and pull, the big lifts first. No lift gets a set more
 *  than the plan has; what does not fit waits. */
function merge(days: ChangedDay[], count: number, longest: number, T: Tables, gear: Gear): ChangedDay[] {
  // A superset is one piece; each piece gets its own label so merged days cannot run together.
  interface Unit { lifts: ProgramExercise[]; rank: number; group: Group | null; at: number }
  const units: Unit[] = []
  for (const day of days) {
    const lifts = day.exercises ?? []
    for (let i = 0; i < lifts.length;) {
      const g = groupOf(lifts, i)
      const end = g ? g.end : i
      const own = lifts.slice(i, end + 1).map((l) => ({ ...l, superset_group: g ? units.length + 1 : null }))
      const rank = Math.min(...own.map((l) => rankOf(l, T)))
      // The first lift of a day is what that day is for, and stands before every other.
      units.push({ lifts: own, rank: i === 0 && rank < 2 ? -1 : rank, group: groupOfLift(own[0]), at: units.length })
      i = end + 1
    }
  }
  type Workout = { unit: Unit; lift: ProgramExercise }[]
  const workouts: Workout[] = Array.from({ length: count }, () => [])
  const used = new Set<ProgramExercise>()
  const order = units.flatMap((u) => u.lifts)
  // Two heavy leg lifts are enough for one workout, and one of them may be a hinge.
  const tooHeavy = (w: Workout, l: ProgramExercise) => {
    const heavy = T.heavy(l.exercise)
    const there = w.flatMap((x) => T.heavy(x.lift.exercise) ?? [])
    return !!heavy && (there.length > 1 || (heavy === 'hinge' && there.includes('hinge')))
  }
  const same = (a: ChangedLift, b: ChangedLift) => a.exercise_id === b.exercise_id
    || (!!(a.standsFor || b.standsFor) && movementOf(a.exercise) === movementOf(b.exercise))
  const free = (w: Workout, l: ProgramExercise) =>
    !used.has(l) && w.length < MOST_LIFTS && !w.some((x) => same(x.lift, l)) && !tooHeavy(w, l)
  const fits = (w: Workout, l: ProgramExercise) => free(w, l) && w.length < longest
  const put = (w: Workout, unit: Unit, may = fits) => {
    for (const lift of unit.lifts) {
      if (!may(w, lift)) continue
      w.push({ unit, lift })
      used.add(lift)
    }
  }
  // Of what may go into a workout: the most important, then no second heavy squat or hinge, then the
  // group that has the fewest sets there, then the plan's own order.
  const clash = (w: Workout, u: Unit) => u.lifts.some((l) => {
    const heavy = T.heavy(l.exercise)
    return !!heavy && w.some((x) => T.heavy(x.lift.exercise) === heavy)
  })
  const best = (w: Workout, may: (u: Unit) => boolean): Unit | undefined => {
    const score = (u: Unit) => [u.rank, Number(clash(w, u)), u.group ? setsOf(w.map((x) => x.lift), u.group) : 0, u.at]
    return units.filter(may).map((u) => ({ u, s: score(u) }))
      .sort((a, b) => a.s.reduce((d, n, i) => d || n - b.s[i], 0))[0]?.u
  }
  const inGroup = (group: Group, l: ProgramExercise) => groupOfLift(l) === group
  for (const group of GROUPS) {
    for (const w of workouts) {
      if (w.some((x) => inGroup(group, x.lift))) continue
      // Legs, push and pull go in even when the plan's own days are shorter than three lifts.
      const unit = best(w, (u) => u.lifts.some((l) => free(w, l) && inGroup(group, l)))
      if (unit) put(w, unit, free)
    }
  }
  // Then the rest, a piece at a time in turns: whole where it fits, split where it does not.
  for (let added = true; added;) {
    added = false
    for (const w of workouts) {
      const unit = best(w, (u) => u.lifts.every((l) => fits(w, l)) && w.length + u.lifts.length <= longest)
        ?? best(w, (u) => u.lifts.some((l) => fits(w, l)))
      if (unit) {
        put(w, unit)
        added = true
      }
    }
  }
  // The first lift of a day is never left waiting for want of room: a small one makes it.
  for (const unit of units.filter((u) => u.rank < 0 && u.lifts.some((l) => !used.has(l)))) {
    const w = workouts.filter((x) => unit.lifts.some((l) => free(x, l)))
      .sort((a, b) => Number(clash(a, unit)) - Number(clash(b, unit)) || a.length - b.length)[0]
    if (w) put(w, unit, free)
  }
  // Legs, push and pull keep four sets a week each where the plan has them: a waiting lift comes in,
  // though the workout grows longer for it.
  const planned = days.flatMap((d) => d.exercises ?? [])
  const inWeek = (group: Group) => setsOf(workouts.flat().map((x) => x.lift), group)
  for (const group of GROUPS) {
    const floor = Math.min(SETS_A_WEEK, setsOf(planned, group))
    while (inWeek(group) < floor) {
      const shortest = [...workouts].sort((a, b) => a.length - b.length)
      const found = shortest.flatMap((w) => {
        const u = best(w, (x) => x.lifts.some((l) => inGroup(group, l) && free(w, l)))
        return u ? [{ w, u }] : []
      })[0]
      if (!found) break
      put(found.w, found.u, free)
    }
  }
  // The heaviest first, legs before the rest, and the small lifts last.
  const legsLast = (u: Unit) => Number(u.group !== 'legs')
  const inOrder = (w: Workout) => [...w].sort((a, b) =>
    a.unit.rank - b.unit.rank || (a.unit.rank < 1 ? legsLast(a.unit) - legsLast(b.unit) : 0) || a.unit.at - b.unit.at
    || a.unit.lifts.indexOf(a.lift) - b.unit.lifts.indexOf(b.lift))

  /** The second heavy leg lift is a light one, and the sets stay within what one workout can hold. */
  const held = (lifts: ProgramExercise[]): { exercises: ProgramExercise[]; why: Reason[] } => {
    const second = lifts.filter((l) => T.heavy(l.exercise))[1]
    const why: Reason[] = []
    const next = lifts.map((l) => {
      if (l !== second) return l
      const share = (w: number) => lighter(w, SECOND.share, l.exercise?.equipment, gear)
      why.push(note(l, 'second'))
      return { ...l, sets: keepHeaviest(l.sets ?? [], SECOND.sets).map((s) => ({ ...s, target_weight: share(s.target_weight) })) }
    })
    const cut = fewerSets(normaliseSupersets(next), (now) => now.reduce((n, l) => n + (l.sets ?? []).length, 0) > MOST_SETS)
    return { exercises: cut.lifts, why: [...why, ...cut.why] }
  }

  // Each workout is saved as the last day it covers, so the round goes on in the right place.
  return workouts.map((w, i) => {
    const { exercises, why } = held(inOrder(w).map((x) => x.lift))
    const chunk = days.slice(Math.floor((i * days.length) / count), Math.floor(((i + 1) * days.length) / count))
    const last = chunk[chunk.length - 1]
    const missing = chunk.flatMap((d) => d.missing ?? [])
    const waiting = order.filter((l) => !used.has(l) && chunk.some((d) => d.exercises.some((x) => liftKey(x) === liftKey(l))))
    // All from one of the plan's days, it is still that day and keeps its name.
    const own = w.length > 0 && w.every((x) => last.exercises.some((l) => liftKey(l) === liftKey(x.lift)))
    return {
      ...last,
      exercises,
      once: true,
      ...(own && { own: true as const }),
      covers: chunk.flatMap((d) => d.covers),
      why: [...chunk.flatMap((d) => d.why), ...why, ...waiting.map((l) => note(l, 'waits'))],
      met: chunk.every((d) => d.met),
      ...(missing.length && { missing }),
    }
  })
}

/** A set at a time from the last lift up while there are too many, so that the first keeps its sets longest
 *  and none goes that need not. A superset is one: a round is done whole or not at all. */
function fewerSets(from: ProgramExercise[], tooMany: (lifts: ProgramExercise[]) => boolean): { lifts: ProgramExercise[]; why: Reason[] } {
  const lifts = [...from]
  for (let end = lifts.length - 1; end >= 0;) {
    const start = groupOf(lifts, end)?.start ?? end
    const most = () => Math.max(...lifts.slice(start, end + 1).map((l) => (l.sets ?? []).length))
    while (tooMany(lifts) && most() > 2) {
      const n = most() - 1
      for (let i = start; i <= end; i++) if (lifts[i].sets.length > n) lifts[i] = { ...lifts[i], sets: keepHeaviest(lifts[i].sets, n) }
    }
    end = start - 1
  }
  const why = lifts.flatMap((l, i) =>
    (l.sets.length < from[i].sets.length ? [note(l, 'sets_cut', { sets: from[i].sets.length }, { sets: l.sets.length })] : []))
  return { lifts, why }
}

/** What a workout takes, the lighter sets before its first heavy lift included. Somebody's own pace has
 *  them in it already. */
const secondsOf = (lifts: ProgramExercise[], pace: number | null, T: Tables): number =>
  planSeconds(lifts) * (pace ?? 1)
  + (pace == null && lifts.some((l) => T.compound(l.exercise) && (l.sets ?? []).some((s) => s.target_weight > 0)) ? WARM_UP_SECONDS : 0)

/** Small lifts off the end, then sets down to two a lift, then push and pull in turns, and when that is still
 *  too long, whole lifts, keeping one for each of legs, push and pull. */
function shorten(day: ChangedDay, seconds: number, pace: number | null, T: Tables): ChangedDay {
  let lifts = [...(day.exercises ?? [])]
  const why: Reason[] = []
  const took = () => secondsOf(lifts, pace, T)
  const long = () => took() > seconds
  const drop = (i: number) => {
    why.push(note(lifts[i], 'dropped', { sets: lifts[i].sets.length }))
    lifts.splice(i, 1)
  }
  for (let i = lifts.length - 1; i >= 0 && lifts.length > 3 && long(); i--) {
    if (isSmall(lifts[i])) drop(i)
  }
  lifts = normaliseSupersets(lifts)
  const fewer = fewerSets(lifts, (now) => secondsOf(now, pace, T) > seconds)
  lifts = fewer.lifts
  why.push(...fewer.why)
  const paired: ProgramExercise[] = []
  while (long()) {
    const free = (group: Group, i: number) => !groupOf(lifts, i) && groupOfLift(lifts[i]) === group
      && lifts[i].sets.every((s) => !s.target_reps || s.target_reps >= LEAST_PAIR_REPS)
    const push = lifts.findIndex((_, i) => free('push', i))
    const pull = lifts.findIndex((_, i) => free('pull', i))
    if (push < 0 || pull < 0) break
    paired.push(lifts[push], lifts[pull])
    const two = [lifts[push], lifts[pull]].map(liftKey)
    lifts = pairWith(lifts, Math.min(push, pull), Math.max(push, pull))
      .map((l) => (two.includes(liftKey(l)) && l.rest_seconds != null && l.rest_seconds < LEAST_PAIR_REST ? { ...l, rest_seconds: LEAST_PAIR_REST } : l))
  }
  while (long()) {
    const group = groupOfLift
    const spare = lifts.map((l, i) => ({ i, rank: rankOf(l, T), spare: !group(l) || lifts.filter((x) => group(x) === group(l)).length > 1 }))
      .filter((x) => x.spare && lifts.length > 1)
      .sort((a, b) => b.rank - a.rank || b.i - a.i)[0]
    if (!spare) break
    drop(spare.i)
    lifts = normaliseSupersets(lifts)
  }
  why.push(...paired.filter((l) => lifts.some((x, i) => liftKey(x) === liftKey(l) && groupOf(lifts, i))).map((l) => note(l, 'paired')))
  return { ...day, exercises: lifts, minutes: Math.round(took() / 60), met: day.met && !long(), why: [...day.why, ...why] }
}

/** The workouts still due, changed as wished. `experience` is the person's, from their settings:
 *  unknown is treated as new. With `left`, the workouts still to come this week, it is the week that is
 *  changed and not the round: a round ends on any day, so the next one's days come after this one's,
 *  fewer days merge only as many as are left, and a place or less time holds for every day. */
export function changeWeek(
  program: Program, wish: Wish, history: readonly Trained[], have: readonly Exercise[], today: string, roles: Roles, experience?: string,
  left?: number, gear: Gear = { weight_unit: 'lbs' },
): ChangedDay[] {
  const T = tables(roles)
  const logged = new Set(history.flatMap((w) => (w.exercises ?? []).map((e) => e.exercise_id)))
  const longest = Math.max(0, ...workoutDays(program).map((d) => (d.exercises ?? []).length))
  const { due, again } = comingDays(program)
  let days: ChangedDay[] = (left == null ? due : [...due, ...again]).map((day: ProgramDay & { why?: Reason[] }) => {
    const moved = wish.place ? atPlace(day, wish, have, logged, roles, T, experience) : { day, missing: [], why: [] }
    return {
      ...moved.day,
      covers: [keyOf(day)],
      why: [...(day.why ?? []), ...moved.why],
      met: !moved.missing.length,
      startable: true,
      ...(moved.missing.length && { missing: moved.missing }),
    }
  })
  if (wish.days != null && days.length) {
    const count = Math.max(1, Math.floor(wish.days))
    const week = left == null ? days : days.slice(0, left)
    // What comes after the merged ones is the plan's own, unless the place or the time is another too.
    const after = wish.place || wish.minutes != null ? days.slice(week.length) : []
    if (count < week.length) days = [...merge(week, count, longest, T, gear), ...after]
  }
  if (wish.minutes != null) {
    days = days.map((d) => shorten(d, wish.minutes! * 60, ownPace(history, d.id, today, workoutDay), T))
  }
  return days.map((d) => ({ ...d, startable: d.exercises.length > 0 }))
}

/** The change as it is saved once agreed to. It holds to the end of the week unless `until` says
 *  otherwise, and never longer than four weeks. */
export function keepChange(days: ChangedDay[], wish: Wish, today: string, until?: string): Change {
  const latest = addDays(today, LONGEST_CHANGE_DAYS - 1)
  const to = until ?? addDays(weekStartOf(today), 6)
  const kind: WishKind[] = [
    ...(wish.place ? ['place' as const] : []),
    ...(wish.days != null ? ['days' as const] : []),
    ...(wish.minutes != null ? ['time' as const] : []),
  ]
  return { from: today, to: to < today ? today : to > latest ? latest : to, kind, days }
}

/** The plan as it was again. The change is put by, not thrown away: what was trained under it is read
 *  by it. Also call this before keeping another one. */
export function endChange(ahead: Ahead, today: string): Ahead {
  const change = ahead.change
  if (!change) return ahead
  const ended = { ...change, to: change.to > today ? today : change.to }
  return { ...ahead, change: null, past: [...(ahead.past ?? []), ...(change.from <= today ? [ended] : [])] }
}
