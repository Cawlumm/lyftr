import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { bestsFromWorkouts, todayStr, type UiMessage, type Workout } from '@lyftr/shared'
import { client, useAuthStore, useBests, useSettingsStore, useTrainingHistory } from '../../lib/lyftr'
import { useCurrentServerUrl } from '../../lib/pendingUploads'
import { useOnNewDay } from '../../lib/newDay'

// The newest page, and a stop for a history no page needs more of. An older server, and the phone's
// own data, answer a page at a time whatever `short` asks for.
const PAGE = 100
const MOST = 1000

// What was read before, for the account and server it was read from: a later visit reads the newest
// page only, and the older ones stand.
let kept: { owner: string; rows: Workout[] } | null = null

async function page(offset: number, short: number): Promise<Workout[]> {
  const rows = await client.workoutAPI.list({ limit: PAGE, offset, short })
  if (!Array.isArray(rows)) throw new Error('unreadable')
  return rows
}

async function read(owner: string, fresh: boolean): Promise<Workout[]> {
  const before = !fresh && kept?.owner === owner ? kept.rows : null
  let rows = await page(0, before ? PAGE : MOST)
  useTrainingHistory.getState().learn(rows.slice(0, PAGE))
  let got = rows.length
  const last = rows[got - 1]?.id
  const from = before && got === PAGE ? before.findIndex((w) => w.id === last) : -1
  if (from >= 0) rows = [...rows, ...before!.slice(from + 1)]
  // Exactly a page may be a page of more; any other count is all there is.
  else while (got === PAGE && rows.length < MOST) {
    const older = await page(rows.length, MOST - rows.length)
    rows = [...rows, ...older]
    got = older.length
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

  useOnNewDay(useCallback(() => {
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
