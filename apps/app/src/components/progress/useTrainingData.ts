import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { bestsFromWorkouts, todayStr, type UiMessage, type Workout } from '@lyftr/shared'
import { client, useAuthStore, useBests, useSettingsStore, useTrainingHistory } from '../../lib/lyftr'
import { useCurrentServerUrl } from '../../lib/pendingUploads'

// The list's largest page, and a stop for a history no page needs more of (1,000 workouts).
const PAGE = 100
const PAGES = 10

// What was read before, for the account and server it was read from: a later visit reads the newest
// page only, and the older ones stand.
let kept: { owner: string; rows: Workout[] } | null = null

async function page(offset: number): Promise<Workout[]> {
  const rows = await client.workoutAPI.list({ limit: PAGE, offset })
  if (!Array.isArray(rows)) throw new Error('unreadable')
  return rows
}

async function read(owner: string, fresh: boolean): Promise<Workout[]> {
  const newest = await page(0)
  useTrainingHistory.getState().learn(newest)
  let rows = newest
  if (newest.length === PAGE) {
    const last = newest[newest.length - 1].id
    const from = !fresh && kept?.owner === owner ? kept.rows.findIndex((w) => w.id === last) : -1
    if (from >= 0) rows = [...newest, ...kept!.rows.slice(from + 1)]
    else {
      for (let n = 1; n < PAGES; n++) {
        const older = await page(n * PAGE)
        rows = [...rows, ...older]
        if (older.length < PAGE) break
      }
    }
  }
  kept = { owner, rows }
  return rows
}

/** Every workout Progress counts from, each exercise's best sets, and how reading them failed. */
export function useTrainingData() {
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const userId = useAuthStore((s) => s.user?.id)
  const server = useCurrentServerUrl()
  const owner = `${userId}@${server}`
  const [workouts, setWorkouts] = useState<Workout[] | null>(() => (kept?.owner === owner ? kept.rows : null))
  const [today, setToday] = useState(todayStr)
  const [error, setError] = useState<UiMessage | null>(null)
  // The bars hang from what is kept; nothing here waits for the server's answer.
  const held = useBests((s) => s.bests)
  const syncBests = useBests((s) => s.sync)
  const bests = useMemo(() => held ?? bestsFromWorkouts(workouts ?? [], today), [held, workouts, today])

  const load = useCallback(async (fresh = false) => {
    setToday(todayStr())
    setWorkouts(await read(owner, fresh))
    setError(null)
  }, [owner])
  const first = useCallback(() => load().catch((err) => setError({ key: 'errors.unknown', cause: err })), [load])

  useEffect(() => { fetchSettings(); void syncBests(); void first() }, [fetchSettings, syncBests, first])
  // A kept tab: read again each time it is shown. A failed one keeps what is on screen.
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    void syncBests()
    load().catch(() => {})
  }, [load, syncBests]))

  const [refreshing, setRefreshing] = useState(false)
  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    useBests.getState().changed()
    await load(true).catch(() => {})
    setRefreshing(false)
  }, [load])

  return {
    workouts, bests, today, error: workouts ? null : error, refreshing, onRefresh,
    retry: useCallback(() => { setError(null); void first() }, [first]),
  }
}
