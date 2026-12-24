// The starter plan on the phone. The server builds the same one (backend/stores/starter_templates.go),
// and cases/starterPlan.json holds both to the same answers: change a rule there first.
import './marker'
import type { TrackingType } from '../utils/trackingType'
import tables from './starterPlans.json'

/** A catalog exercise, with its tracking type as this person sees it. */
export interface CatalogExercise {
  id: number
  slug: string
  name: string
  equipment: string
  tracking_type: TrackingType
  is_custom?: boolean
  /** Gone from the catalog, archived or merged into another row. */
  hidden?: boolean
}

export interface StarterAnswers {
  goal?: string
  experience?: string
  days_per_week: number
  equipment?: string[]
}

export interface PlanSet {
  set_number: number
  target_reps: number
  target_weight: number
  target_duration: number
  target_distance: number
}

export interface PlanExercise {
  exercise_id: number
  rest_seconds: number
  sets: PlanSet[]
}

export interface BuiltPlan {
  name: string
  notes: string
  days: { name: string; exercises: PlanExercise[] }[]
}

interface Pick {
  name: string
  equipment: string
  /** What the equipment value does not say: a bench, or the rest of a gym. */
  needs?: 'bench' | 'gym'
  seasoned?: boolean
  heavy?: boolean
  max?: number
  least?: number
}

interface Slot {
  compound?: boolean
  pull?: boolean
  mixed?: boolean
  trained: string[][]
  novice?: string[][]
}

interface Day {
  name: string
  core?: boolean
  slots: string[]
  novice?: string[]
}

interface Scheme {
  sets: number
  reps: number
  rest: number
}

interface Prescription {
  main: Scheme
  compound: Scheme
  accessory: Scheme
  perDay: number
}

interface SplitDay {
  day: string
  as?: string
}

interface Tables {
  name: string
  names: Record<string, Record<string, string>>
  hold: Record<string, number>
  picks: Record<string, Pick>
  slots: Record<string, Slot>
  days: Record<string, Day>
  splits: Record<string, { simple: SplitDay[]; trained?: SplitDay[] }>
  prescriptions: Record<string, Record<string, Prescription>>
}

const T = tables as unknown as Tables
const MIN_EXERCISES = 3
const LOADS = ['barbell', 'dumbbell', 'machine', 'cable']
const LIGHT = ['bands', 'exercise-ball', 'medicine-ball']

const own = <V>(record: Record<string, V>, key: string): V | undefined =>
  Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined

/** A bodyweight move anyone can do on the floor, as opposed to a pull-up. */
const onFloor = (p: Pick) => p.equipment === 'body-only' && p.needs !== 'gym'
/** A move whose load cannot be raised to suit a low rep target. */
const isLight = (p: Pick) => onFloor(p) || LIGHT.includes(p.equipment)

interface Lift {
  pick: Pick
  exercise: CatalogExercise
  slot: string
}

/** Finds a pick in the catalog: by slug, else the oldest row of that name. Never a person's own. */
function matcher(catalog: CatalogExercise[]) {
  const bySlug = new Map<string, CatalogExercise>()
  const byName = new Map<string, CatalogExercise>()
  for (const e of [...catalog].sort((a, b) => a.id - b.id)) {
    if (e.is_custom || e.hidden) continue
    if (!bySlug.has(e.slug)) bySlug.set(e.slug, e)
    const name = e.name.toLowerCase()
    if (!byName.has(name)) byName.set(name, e)
  }
  return (slug: string, name: string) => bySlug.get(slug) ?? byName.get(name)
}

function settings(a: StarterAnswers) {
  const level = own(T.prescriptions, a.experience ?? '') ? a.experience! : 'new'
  const goal = own(T.prescriptions[level], a.goal ?? '') ? a.goal! : 'build_muscle'
  const rx = { ...T.prescriptions[level][goal] }
  // Five or six sessions a week are more than a new lifter needs (ACSM 2009), so each is kept short.
  if (level === 'new' && a.days_per_week > 4) {
    rx.perDay = 4
    rx.compound = { ...rx.compound, sets: 2 }
  }
  // Keeping the habit is the goal here, so once the week is split the sessions get shorter too.
  if (level === 'new' && goal === 'stay_consistent' && a.days_per_week > 3) rx.perDay = 4
  return { level, goal, rx, have: new Set(['body-only', ...(a.equipment ?? [])]) }
}

/** Builds the plan the answers ask for, or null when the catalog cannot fill some day of it. */
export function buildStarterPlan(answers: StarterAnswers, catalog: CatalogExercise[], locale = 'en'): BuiltPlan | null {
  const split = own(T.splits, String(answers.days_per_week))
  if (!split) return null
  const { level, goal, rx, have } = settings(answers)
  const isNew = level === 'new'
  const find = matcher(catalog)
  // How often each exercise is in the plan so far, so that days take turns.
  const uses = new Map<number, number>()
  const used = (l: Lift) => uses.get(l.exercise.id) ?? 0
  let coreDays = 0

  const owns = (p: Pick) => {
    const gym = have.has('machine') || have.has('cable')
    return have.has(p.equipment) && (p.needs !== 'gym' || gym) && (p.needs !== 'bench' || gym || have.has('barbell'))
  }

  /** The least used exercise of the slot's first group that offers one not already in the day. */
  function choose(slotName: string, day: Lift[], dayIndex: number, capped: boolean): Lift | undefined {
    const slot = T.slots[slotName]
    // A new lifter who wants to get stronger learns one barbell lift a day, first while fresh, from
    // the second session on.
    const firstBarbell = goal === 'get_stronger' && have.has('barbell') && dayIndex > 0 && day.length === 0
    const groups = (isNew && !firstBarbell && slot.novice) || slot.trained
    // Two barbell lifts in a new lifter's day at most, the second kept for a pull.
    const barbellFull = day.filter(l => l.pick.equipment === 'barbell').length >= (slot.pull ? 2 : 1)
    let loaded = false
    for (const group of groups) {
      let open: Lift[] = []
      let loadable = false
      let kit = false
      for (const slug of group) {
        const pick = T.picks[slug]
        if (!onFloor(pick)) loadable = true
        if (!owns(pick) || (pick.seasoned && level !== 'experienced')) continue
        if (pick.heavy && (goal !== 'get_stronger' || isNew || day.length > 0)) continue
        if (capped && isNew && pick.equipment === 'barbell' && barbellFull) continue
        const exercise = find(slug, pick.name)
        if (!exercise || exercise.tracking_type === 'distance_time') continue
        if (!onFloor(pick)) kit = true
        if (!isLight(pick)) loaded = true
        if (day.some(l => l.exercise.id === exercise.id)) continue
        open.push({ pick, exercise, slot: slotName })
      }
      // Strength comes from loads heavy enough for few reps, and the floor has no row, so whoever has
      // a load for either is not given the floor move.
      if (!slot.mixed && ((loadable && !kit) || (loaded && (slot.pull || goal === 'get_stronger')))) {
        open = open.filter(l => !onFloor(l.pick))
      }
      if (open.length > 0) return open.reduce((best, l) => (used(l) < used(best) ? l : best))
    }
    return undefined
  }

  /** The exercises of one day, in session order. */
  function fill(day: Day, dayIndex: number): Lift[] {
    const slots = (isNew && day.novice) || day.slots
    const lifts: Lift[] = []
    const add = (slot: string, capped = true) => {
      const lift = choose(slot, lifts, dayIndex, capped)
      if (lift) lifts.push(lift)
    }
    // A core day keeps its last place for core work.
    const room = day.core ? rx.perDay - 1 : rx.perDay
    for (const slot of slots) if (lifts.length < room) add(slot)
    if (day.core) {
      const last = goal === 'lose_weight' && coreDays % 2 === 0 ? 'finisher' : 'core'
      coreDays++
      if (lifts.length < room) add('core')
      add(last)
    }
    // A thin catalog: anything the person can do beats no plan.
    for (const slot of [...slots, ...Object.keys(T.slots).sort()]) {
      if (lifts.length >= MIN_EXERCISES) break
      add(slot, false)
    }
    for (const l of lifts) uses.set(l.exercise.id, used(l) + 1)
    return lifts
  }

  function prescribe({ pick, exercise, slot }: Lift, position: number): PlanExercise {
    let scheme = rx.accessory
    if (T.slots[slot].compound) {
      // A Romanian deadlift is not a lift to grind; only a real deadlift gets the main scheme.
      scheme = position < 2 && (slot !== 'hinge' || pick.heavy) ? rx.main : rx.compound
    }
    let { sets, reps, rest } = scheme
    if (pick.heavy) sets = Math.min(sets, 3)
    if (isLight(pick)) {
      reps = Math.max(reps, goal === 'get_stronger' ? 8 : 10)
      rest = Math.min(rest, 90)
    }
    const timed = exercise.tracking_type === 'time' || exercise.tracking_type === 'time_weight'
    let target = Math.max(reps, pick.least ?? 0)
    if (timed) {
      target = T.hold[level]
      rest = Math.min(rest, 60)
    }
    if (pick.max) target = Math.min(target, pick.max)
    return {
      exercise_id: exercise.id,
      rest_seconds: rest,
      sets: Array.from({ length: sets }, (_, i) => ({
        set_number: i + 1,
        target_reps: timed ? 0 : target,
        target_weight: 0,
        target_duration: timed ? target : 0,
        target_distance: 0,
      })),
    }
  }

  const loadedKit = LOADS.some(e => have.has(e))
  const week = (!isNew && loadedKit && split.trained) || split.simple
  // Names are written once, in the reader's language; a program's names are the person's to edit.
  const names = own(T.names, locale.split('-')[0].toLowerCase()) ?? {}
  const named = (name: string) => names[name] ?? name

  const days: BuiltPlan['days'] = []
  for (const [i, entry] of week.entries()) {
    const day = T.days[entry.day]
    const lifts = fill(day, i)
    if (lifts.length < MIN_EXERCISES) return null
    days.push({ name: named(entry.as ?? day.name), exercises: lifts.map(prescribe) })
  }
  return { name: named(T.name), notes: '', days }
}
