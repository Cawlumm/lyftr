// What the rules read: the workouts (or made-up ones), which days are done, and the exercise list.
import { useCallback, useEffect, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { TFunction } from 'i18next'
import {
  todayStr, workoutDay, type Exercise, type OutboxEntry, type Program, type ProgramDay, type ProgramRounds, type UserSettings, type Workout,
} from '@lyftr/shared'
import roles from '@lyftr/shared/src/utils/starterPlans.json'
import type { Gear, Trained, Wish } from '@lyftr/shared/src/pro/types'
import { bareExercise, numbered } from '@lyftr/shared/src/pro/weekDoc'
import { trained } from '@lyftr/shared/src/pro/trained'
import { activeChange, asPlanned, dated, doneUnder, heldBack, keptWeek, previewWeek, withCovered, type KeptWeek, type Preview, type ShownDay, type StartedDay } from '@lyftr/shared/src/pro/week'
import { client, useServerInfo, useSettingsStore } from '../../lib/lyftr'
import { pendingAsWorkout, useCurrentServerUrl, usePendingUploads } from '../../lib/pendingUploads'
import { loadTrySettings, useTrySettings } from '../../shop/trySettings'
import { endWayBack, everyExercise, loadFit, syncFit, useFitStore, type Kept } from './store'
import { named } from './words'

// The try page's made-up past. A release build has neither.
const madeUpHistory = __DEV__
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? (require('@lyftr/shared/src/pro/try/history') as typeof import('@lyftr/shared/src/pro/try/history')).madeUpHistory
  : null

const DAY_MINUTES = 24 * 60

export function useGear(): Gear {
  const settings = useSettingsStore((s) => s.settings)
  return { weight_unit: settings.weight_unit, plates_lbs: settings.plates_lbs, plates_kg: settings.plates_kg }
}

/** Workouts still waiting to upload: they were done, whatever the server knows. */
export function useQueued(): OutboxEntry[] {
  const serverUrl = useCurrentServerUrl()
  return usePendingUploads().filter((e) => e.server_url === serverUrl)
}

/** The server's rounds of these programs, read again each time the page is come back to. */
export function useRoundsOf(ids: number[]): Record<number, ProgramRounds> {
  const can = !!useServerInfo()?.program_rounds
  const [rounds, setRounds] = useState<Record<number, ProgramRounds>>({})
  const wanted = ids.join()
  useFocusEffect(useCallback(() => {
    if (!can || !wanted) return
    let gone = false
    for (const id of wanted.split(',').map(Number)) {
      client.programAPI.rounds(id, { limit: 52 }).then((r) => { if (!gone && Array.isArray(r?.rounds)) setRounds((all) => ({ ...all, [id]: r })) }, () => {})
    }
    return () => { gone = true }
  }, [can, wanted]))
  return rounds
}

/** A workout of the plan, as far as a changed week asks: listed by the server or still waiting. */
interface Done { program_day_id: number | null; day: string; covered_day_ids?: number[] }

const waitingDone = (queued: OutboxEntry[], programId: number): Done[] => queued.filter((e) => e.payload.program_id === programId).map((e) => ({
  program_day_id: (e.payload.program_day_id as number | null | undefined) ?? null, day: dayOf(e), covered_day_ids: e.payload.covered_day_ids as number[] | undefined,
}))
const dayOf = (e: OutboxEntry) => workoutDay(e.payload as { started_at: string })

export interface Read<P> {
  /** The program with the days a changed workout covered marked done. */
  marked: P
  /** What this week's change makes of it; null without one. */
  week: KeptWeek | null
  /** The days one of its workouts was done. */
  trained: string[]
  /** The easier weeks after a break are done, so what was lifted in them is asked for (heldBack). */
  asksLifted: boolean
}

/** A program as this week reads it. `lifted` are the workouts of late; without them a lift coming back
 *  after a break stays at its easier weight. */
export function readWeek<P extends Program>(
  asSent: P, kept: Kept, rounds: ProgramRounds | undefined, queued: OutboxEntry[], gear: Gear, t: TFunction, lifted: readonly Trained[] = [],
): Read<P> {
  const program = numbered(asSent)
  const today = todayStr()
  const waiting = waitingDone(queued, program.id)
  const listed: Done[] = (rounds?.rounds ?? []).flatMap((r) => r.workouts)
  const all = [...listed, ...waiting]
  const trained = all.map((w) => w.day)
  const started = kept.started[program.id] ?? []
  const marked = withRound(program, started, rounds, queued)
  const calendar = dated(kept.programs[program.id] ?? [], trained, today, program)
  const changes = heldBack(program, calendar, [...lifted, ...queued.map(pendingAsWorkout)], gear)
  const found = activeChange(changes, today)
  const active = found && !asPlanned(found, found.days) ? found : null
  const week = active && keptWeek(marked, changes, doneUnder(active, all, started), gear, today)
  const name = <D extends ProgramDay>(d: D): D => named(d, active!.days, t)
  return {
    marked: withRound(asSent, started, rounds, queued), trained, asksLifted: !!activeChange(calendar, today)?.hold,
    week: week && { ...week, left: week.left.map(name), done: week.done.map(name), program: { ...week.program, days: week.program.days.map(name) } },
  }
}

/** The workouts of late, read only while a way back after a break asks for them. A way back with nothing
 *  left to hold is ended, so that it is never asked about again. */
export function useLifted(programs: readonly Program[], kept: Kept, rounds: Record<number, ProgramRounds>, queued: OutboxEntry[], gear: Gear, t: TFunction): Trained[] | undefined {
  const [lifted, setLifted] = useState<Trained[]>()
  // The rounds say which weeks are done: before them nothing is known.
  const asking = programs.filter((p) => rounds[p.id] && readWeek(p, kept, rounds[p.id], queued, gear, t).asksLifted)
  const wanted = asking.map((p) => p.id).join()
  useFocusEffect(useCallback(() => {
    if (!wanted) return
    let gone = false
    client.workoutAPI.list({ limit: 100 }).then((list) => { if (!gone && Array.isArray(list)) setLifted(list as Trained[]) }, () => {})
    return () => { gone = true }
  }, [wanted]))
  const over = lifted ? asking.filter((p) => !readWeek(p, kept, rounds[p.id], queued, gear, t, lifted).week).map((p) => p.id).join() : ''
  useEffect(() => { for (const id of over ? over.split(',').map(Number) : []) endWayBack(id).catch(() => {}) }, [over])
  return lifted
}

/** What this week made of a day of the plan: a workout to do, one that is done, or nothing that can be
 *  done there. Null where the day is as planned. */
export function changedFor(week: KeptWeek | null, day: ProgramDay | undefined): { day: ShownDay | null; done: boolean } | null {
  if (!week || !day) return null
  const covering = (list: readonly ProgramDay[]) => list.find((d) => 'covers' in d && (d as ShownDay).covers.includes(String(day.id))) as ShownDay | undefined
  const open = covering(week.program.days)
  if (open) return { day: open.exercises.length ? open : null, done: false }
  const done = covering(week.done)
  // With every changed workout done the plan goes on: a day of its next round is as planned.
  if (done && !week.left.length && !week.program.done_day_ids?.includes(day.id!)) return null
  if (done) return { day: done, done: true }
  return covering(week.change.days) ? { day: null, done: false } : null
}

/** The covered days of the round the server shows, or of a workout still waiting, marked done. */
export function withRound<P extends Pick<Program, 'id' | 'days' | 'done_day_ids' | 'current_day_index'>>(
  program: P, started: StartedDay[], rounds: ProgramRounds | undefined, queued: OutboxEntry[],
): P {
  const waiting = waitingDone(queued, program.id)
  const covers = [...started, ...waiting.flatMap((w) => (w.program_day_id != null && w.covered_day_ids?.length ? [{ id: w.program_day_id, day: w.day, covers: w.covered_day_ids }] : []))]
  return covers.length ? withCovered(program, covers, [...(rounds?.rounds.find((r) => r.current)?.workouts ?? []), ...waiting]) : program
}

export interface FitData {
  program: Program
  history: Trained[]
  rounds: ProgramRounds | undefined
  have: Exercise[]
}

// The list gives a hundred at a time. Another training may fill the first page while the plan stood
// still, so it is read until the plan's own workouts are there.
const PLAN_WORKOUTS = 24
async function everyWorkout(programId: number, rounds: ProgramRounds | undefined): Promise<Trained[]> {
  const of = (list: Workout[]) => trained(list, rounds?.rounds ?? [], programId)
  const wanted = Math.min(PLAN_WORKOUTS, (rounds?.rounds ?? []).reduce((n, r) => n + r.workouts.length, 0))
  const all: Workout[] = []
  for (let page = 0; page < 5; page++) {
    const next = (await client.workoutAPI.list({ limit: 100, offset: page * 100 })) ?? []
    all.push(...next)
    if (next.length < 100 || of(all).filter((w) => w.program_id === programId).length >= wanted) break
  }
  return of(all)
}

/** Everything a preview needs. `withList` asks for the whole exercise list too, for another place. */
export async function readFit(programId: number, gear: Gear, withList: boolean): Promise<FitData> {
  if (madeUpHistory) await loadTrySettings()
  // A wish is added to what was asked before: another place kept from earlier needs the list too.
  await loadFit()
  // On a phone that has not seen it yet it is still on its way from the server.
  await syncFit(30_000)
  const placed = !!useFitStore.getState().programs[programId]?.some((c) => c.wish?.place)
  const { history: madeUp, away } = useTrySettings.getState()
  const pretend = !!madeUpHistory && (madeUp || away)
  const [program, rounds, have] = await Promise.all([
    client.programAPI.get(programId),
    client.programAPI.rounds(programId, { limit: 52 }).catch(() => undefined),
    withList || placed ? everyExercise() : Promise.resolve<Exercise[]>([]),
  ])
  // Away needs a past of its own: a real workout from last week would undo it.
  const history = pretend ? madeUpHistory!(program, todayStr(), gear, { away }) : await everyWorkout(programId, rounds)
  return { program: numbered(program), history, rounds, have: have.map(bareExercise) }
}

/** What the rules make of a wish, from what was read and what is kept. */
export function previewOf(data: FitData, wish: Wish, kept: Kept, queued: OutboxEntry[], gear: Gear, settings: Pick<UserSettings, 'experience' | 'days_per_week'>, t: TFunction): Preview {
  const { marked, week } = readWeek(data.program, kept, data.rounds, queued, gear, t, data.history)
  const waiting = waitingDone(queued, data.program.id)
  return previewWeek({
    program: { ...marked, done_day_ids: [...new Set([...(marked.done_day_ids ?? []), ...waiting.flatMap((w) => w.program_day_id ?? [])])] },
    wish, history: data.history, waiting: queued.map(dayOf), have: data.have, gear, today: todayStr(), roles,
    experience: settings.experience ?? undefined, perWeek: settings.days_per_week, held: kept.programs[data.program.id],
    done: new Set((week?.done ?? []).map((d) => d.id!)),
  })
}

/** The times that make one of this week's workouts shorter, of those there are, and what the longest of
 *  them takes without. */
export function shorterTimes(times: readonly number[], made: (wish: Wish) => Preview): { times: number[]; longest: number } {
  const weekOf = (minutes: number) => { const p = made({ minutes }); return p.days.slice(0, p.now) }
  const lifts = (days: ShownDay[]) => JSON.stringify(days.map((d) => d.exercises))
  // As long as it likes: the week as it is without a time asked for.
  const whole = weekOf(DAY_MINUTES)
  const longest = Math.max(0, ...whole.map((d) => d.minutes ?? 0))
  return { longest, times: times.filter((m) => m < longest && lifts(weekOf(m)) !== lifts(whole)) }
}
