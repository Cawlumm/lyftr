import type { TFunction } from 'i18next'
import { dayColours, shortExerciseName,
  addDays, formatDay, upcomingDayLabel, dayAfter, nextWorkoutDay, plannedDaysThisWeek, weekStartOf, workoutDay,
  type Program, type ProgramDay, type Workout,
} from '@lyftr/shared'
import type { HomeNext } from './homeNext'

/** How many of the newest workouts to ask for: one week is drawn, at up to four workouts a day. More
 *  than NEW_LIFTER_WORKOUTS, which Home's list also counts towards (useTrainingHistory.learn). */
export const WEEK_WORKOUTS = 28

// The week as Home draws it and talks about it: a peg for each day, a plate for each working set.
export interface RackDay {
  day: string
  /** `plan` is today's, `later` a day still to come, `none` a day with nothing on it. */
  how: 'done' | 'plan' | 'later' | 'none'
  /** Plates per exercise, bottom up. */
  groups: number[]
  /** Of its kind of day, 0 to 3 (dayColours); a day still planned has the one it will be. */
  colour?: number
  /** How many of each group are done, while the workout runs. */
  filled?: number[]
  /** The workout a done peg opens; unset for one still waiting on the phone. */
  workoutId?: number
  /** Saved on this phone, not on the server yet. */
  queued?: boolean
}

// A program's sets carry no warm-up mark, a logged workout's do.
export const workingSets = (exercises: { sets?: object[] | null }[] | null | undefined): number[] =>
  (exercises ?? []).map((e) => (e.sets ?? []).filter((s) => !(s as { is_warmup?: boolean }).is_warmup).length).filter((n) => n > 0)

export interface WeekOfRack {
  today: string
  /** Finished workouts the server has. */
  listed: Workout[]
  /** Finished workouts waiting to upload, shaped as the server's. */
  queued: Workout[]
  /** The plan's next workout, if there is a plan. */
  plan: { program: Program; day: ProgramDay } | null
  /** 0 or unset when never said. */
  daysPerWeek?: number
  /** The day chosen for the next workout. */
  picked?: string
  /** The running workout: sets per exercise, and how many of them are ticked. */
  live?: { groups: number[]; filled: number[] } | null
}

export function rackWeek({ today, listed, queued, plan, daysPerWeek, picked, live }: WeekOfRack): RackDay[] {
  const monday = weekStartOf(today)
  const all = [...listed, ...queued]
  const trained = all.map(workoutDay)
  // Oldest first, so a kind of day keeps its colour; the plan's own days after what was trained.
  const colourOf = dayColours([
    ...[...all].sort((a, b) => a.started_at.localeCompare(b.started_at)).map((w) => w.name ?? ''),
    ...(plan?.program.days ?? []).filter((d) => !d.is_rest_day).map((d) => d.name ?? ''),
  ])

  // The days still to train this week, each with its turn of the program.
  // The first ever is on no day until one is chosen: a rested evening is not a missed workout.
  const ahead = !plan || (trained.length === 0 && !picked) ? [] : daysPerWeek || picked
    ? plannedDaysThisWeek({ daysPerWeek: daysPerWeek ?? 0, trained, today, picked })
    // Without a number of days there is only today to speak of.
    : trained.includes(today) ? [] : [today]
  const turns = new Map<string, { groups: number[]; colour: number }>()
  let turn = plan?.day
  for (const day of ahead) {
    if (!plan || !turn) break
    turns.set(day, { groups: workingSets(turn.exercises), colour: colourOf(turn.name ?? '') })
    turn = dayAfter(plan.program, turn) ?? turn
  }

  return Array.from({ length: 7 }, (_, i): RackDay => {
    const day = addDays(monday, i)
    const done = all.filter((w) => workoutDay(w) === day)
    // Oldest first, so the first workout of a day lies at the bottom.
    const lifted = [...done].reverse().flatMap((w) => workingSets(w.exercises))
    // A workout running now goes on top of what the day already has.
    if (day === today && live) return { day, how: 'plan', groups: [...lifted, ...live.groups], filled: [...lifted, ...live.filled], colour: turns.get(day)?.colour }
    if (done.length > 0) {
      const waiting = done.some((w) => queued.includes(w))
      return {
        day,
        how: 'done',
        groups: lifted,
        colour: colourOf(done[0].name ?? ''),
        workoutId: done.find((w) => !queued.includes(w))?.id,
        queued: waiting,
      }
    }
    const turn = turns.get(day)
    return turn ? { day, how: day === today ? 'plan' : 'later', ...turn } : { day, how: 'none', groups: [] }
  })
}

export type HomeDay =
  /** The plan's workout is there to start: today's, or the first ever. */
  | { mode: 'ready' | 'first' }
  /** Nothing is due today. `on` is the day of the next one, '' when never said how often. */
  | { mode: 'dayOff' | 'doneToday'; on: string }
  | { mode: 'weekDone'; on: string; count: number }

export function homeDay({ trained, daysPerWeek, today, picked }: { trained: string[]; daysPerWeek?: number; today: string; picked?: string }): HomeDay {
  if (trained.length === 0) return { mode: 'first' }
  const on = daysPerWeek || picked ? nextWorkoutDay({ daysPerWeek: daysPerWeek ?? 0, trained, today, picked }) : ''
  if (picked === today && !trained.includes(today)) return { mode: 'ready' }
  const monday = weekStartOf(today)
  // Days, like the plates of the week under it: two workouts on one day are one.
  const count = new Set(trained.filter((d) => d >= monday && d <= addDays(monday, 6))).size
  if (daysPerWeek && count >= daysPerWeek) return { mode: 'weekDone', on, count }
  if (trained.includes(today)) return { mode: 'doneToday', on }
  if (on && on !== today) return { mode: 'dayOff', on }
  return { mode: 'ready' }
}

/** When the next workout is, as far as the person ever said how often they train. */
export function nextWhen(on: string, today: string, name: string, t: TFunction): string {
  if (!on || on <= today) return t('home.day.next', { next: name })
  return upcomingDayLabel(on) === t('common.day.tomorrow')
    ? t('home.day.nextTomorrow', { next: name })
    : t('home.day.nextOn', { next: name, day: formatDay(on, 'weekdayLong') })
}

/** What the hero's sub line counts. */
export const daySummary = (next: Extract<HomeNext, { kind: 'plan' }>) => ({
  exercises: (next.day.exercises ?? []).length,
  sets: workingSets(next.day.exercises).reduce((a, b) => a + b, 0),
  first: shortExerciseName(next.day.exercises?.[0]?.exercise?.name ?? ''),
})

