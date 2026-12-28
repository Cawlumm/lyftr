import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import {
  entryDay, hasOwnTargets, isDailyStats,
  type DailyStats, type Program, type UiMessage, type WeightLog, type WeightStats, type Workout,
  todayStr,
  type UserSettings, type WeeksHeld,
} from '@lyftr/shared'
import { client, phoneData, useAuthStore, useSettingsStore, useTrainingHistory } from '../../lib/lyftr'
import { useOnReceived } from '../../lib/received'
import { WEEK_WORKOUTS } from './week'

const DEFAULT_FOOD: DailyStats = {
  date: '', total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0, total_fiber: 0, workout_count: 0,
}

export const hasFood = (f: DailyStats) => f.total_calories > 0 || f.total_protein > 0 || f.total_carbs > 0 || f.total_fat > 0
/** hasOwnTargets, where a phone starts with four zeros, which are none. A server account's 0 stays its own. */
export const hasChosenTargets = (s: UserSettings, onPhone: boolean) =>
  hasOwnTargets(s) && (!onPhone || !!(s.calorie_target || s.protein_target || s.carb_target || s.fat_target))

/** What did not come. The first one is the whole page's failure; these are the parts. */
export type HomePart = 'programs' | 'food' | 'weight'

// Everything Home reads, and how it fails: the workouts carry the page, each other read its own part.
export function useHomeData() {
  const settings = useSettingsStore((s) => s.settings)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  // Re-read on every load rather than once at mount: this tab stays mounted for the life of the
  // process, so an app left open overnight kept yesterday's header and week.
  const [now, setNow] = useState(() => new Date())
  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [programs, setPrograms] = useState<Program[]>([])
  const [food, setFood] = useState<DailyStats>(DEFAULT_FOOD)
  // Whether food was logged lately, asked only when today has none and the targets are the defaults:
  // the food line belongs to people who use it, in the morning too.
  const [ateLately, setAteLately] = useState(false)
  const [weightLogs, setWeightLogs] = useState<WeightLog[]>([])
  const [weightStats, setWeightStats] = useState<WeightStats | null>(null)
  // What the weeks in a row are counted from; null where the phone's data is not in use.
  const [weeksHeld, setWeeksHeld] = useState<WeeksHeld | null>(null)
  const [loading, setLoading] = useState(true)
  // Failures are kept as a UiMessage (a key and the failure that caused it), not as a sentence,
  // so a banner already on screen follows a language switch.
  const [error, setError] = useState<UiMessage | null>(null)
  // The secondary reads are caught so one dead endpoint cannot blank a working page. What they must
  // not do is then say nothing: a failed /food/stats read as 0 kcal is "hasn't eaten yet".
  const [missing, setMissing] = useState<Partial<Record<HomePart, UiMessage>>>({})

  const load = useCallback(async () => {
    setNow(new Date())
    // A 200 that is not a list is not an empty list. Unchecked, a half-deployed backend
    // or a proxy in front of the wrong service rendered "No workouts logged yet" and
    // "Log your first weight" — the empty-account screen, from a reply we could not read.
    const rows = <T,>(v: T[] | null | undefined): T[] => {
      if (!Array.isArray(v)) throw new Error('unreadable')
      return v
    }
    const absent: Partial<Record<HomePart, UiMessage>> = {}
    const note = (what: HomePart, err: unknown) => {
      absent[what] = { key: 'errors.unknown', cause: err }
    }
    const [ws, ps, [fs, lately], wl, wst, held] = await Promise.all([
      // Uncaught on purpose, mirroring web: this is the primary request, and it is
      // what lets a total outage reject load() and reach the ErrorState below. With
      // all five caught, load() could never fail, so the error screen was
      // unreachable and an outage rendered every tile at 0, silently.
      client.workoutAPI.list({ limit: WEEK_WORKOUTS }).then(rows),
      client.programAPI.list({ limit: 100 }).then(rows).catch((err) => { note('programs', err); return [] as Program[] }), // backend's max — Up Next must see every program
      client.foodAPI.stats(todayStr())  // the real today, as load() re-reads it
        // A 200 carrying the wrong shape never reaches the catch; unchecked, the missing
        // field goes through Math.round and the card reads "NaN".
        .then((fs) => (isDailyStats(fs) ? fs : Promise.reject(new Error('unreadable'))))
        .catch((err) => { note('food', err); return DEFAULT_FOOD })
        .then(async (fs): Promise<[DailyStats, boolean]> => {
          if (hasFood(fs) || hasChosenTargets(useSettingsStore.getState().settings, useAuthStore.getState().place === 'phone')) return [fs, true]
          // A failed read is not "never logs food".
          return [fs, await client.foodAPI.history(90).then((h) => rows(h).length > 0).catch(() => true)]
        }),
      client.weightAPI.list({ limit: 14 }).then(rows).catch((err) => { note('weight', err); return [] as WeightLog[] }),
      client.weightAPI.stats().catch((err) => { note('weight', err); return null }),
      phoneData && useAuthStore.getState().place === 'phone' ? phoneData.weeks.held().catch(() => null) : null,
    ])
    setWeeksHeld(held)
    setWorkouts(ws)
    setPrograms(ps)
    setFood(fs || DEFAULT_FOOD)
    setAteLately(lately)
    useTrainingHistory.getState().learn(ws)
    // A read that works ends an earlier failure, whichever way it was asked for.
    setError(null)
    setWeightLogs(wl)
    setWeightStats(wst)
    setMissing(absent)
  }, [])

  useEffect(() => {
    fetchSettings()
    load()
      .catch((err) => setError({ key: 'errors.unknown', cause: err }))
      .finally(() => setLoading(false))
  }, [fetchSettings, load])

  // Keep-mounted tab → refetch on re-focus (skip the first, the mount effect fetched).
  const focusedOnce = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) { focusedOnce.current = true; return }
      // A failed refocus refetch keeps the stale-but-real data already on screen;
      // replacing a populated dashboard with an error over a background refresh
      // would be the louder wrong. The catch exists because load() can reject now.
      load().catch(() => {})
    }, [load])
  )
  useOnReceived(useCallback(() => { load().catch(() => {}) }, [load]))

  const retry = useCallback(() => {
    setError(null)
    setLoading(true)
    load().catch((err) => setError({ key: 'errors.unknown', cause: err })).finally(() => setLoading(false))
  }, [load])

  const [refreshing, setRefreshing] = useState(false)
  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    // Same shape as the refocus refetch: pull-to-refresh over live data keeps the
    // data on a failure; the spinner stopping with nothing changed is the signal.
    await load().catch(() => {})
    setRefreshing(false)
  }, [load])

  const addWeight = useCallback((log: WeightLog) => {
    // Same order the server returns (logged_on DESC, logged_at DESC), so the optimistic row sits
    // where the next refetch will put it. Sorting by the instant alone can place a cross-zone entry
    // above or below its own label.
    setWeightLogs((prev) => [log, ...prev.filter((p) => p.id !== log.id)].sort((a, b) => entryDay(b).localeCompare(entryDay(a)) || new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime()))
    // Dropping the stats rather than keeping them: the entry just logged is in them, so a failed
    // refetch leaves a 7d trend that is wrong, not merely old. The change hides when they are absent.
    client.weightAPI.stats().then(setWeightStats).catch(() => setWeightStats(null))
  }, [])

  return {
    now, addWeight, workouts, programs, food, ateLately, weightLogs, weightStats, weeksHeld, loading, error, missing,
    refreshing, onRefresh, retry, load,
    /** A plan just built belongs on the page at once. */
    addProgram: useCallback((program: Program) => setPrograms((ps) => [program, ...ps]), []),
  }
}
