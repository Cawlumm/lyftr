import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { uiMessage, type HistoryRow, type Program, type UiMessage } from '@lyftr/shared'
import { client, useBests, useSettingsStore } from '../../lib/lyftr'
import { useOnNewDay } from '../../lib/newDay'
import { useOnReceived } from '../../lib/received'
import { readHistory } from '../../lib/historyRows'

// Enough to say whether today was trained and this week is done.
const RECENT = 14

/** What Plan reads: the programs carry the page; the last workouts fail quietly. */
export function usePlan() {
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const syncBests = useBests((s) => s.sync)
  const [programs, setPrograms] = useState<Program[] | null>(null)
  const [recent, setRecent] = useState<HistoryRow[] | null>(null)
  const [error, setError] = useState<UiMessage | null>(null)

  const load = useCallback(async () => {
    // Failing, the page stands without them: it then says nothing of today or this week.
    const workouts = readHistory(0, RECENT).then(setRecent, () => {})
    try {
      const rows = await client.programAPI.list({ limit: 100 })
      if (!Array.isArray(rows)) throw new Error('unreadable')
      setPrograms(rows)
      setError(null)
    } catch (cause) {
      // A later read that fails keeps what is on screen.
      setError({ key: 'errors.unknown', cause })
    }
    await workouts
  }, [])

  useEffect(() => { fetchSettings(); void syncBests(); void load() }, [fetchSettings, syncBests, load])
  const focused = useRef(false)
  useFocusEffect(useCallback(() => {
    if (!focused.current) { focused.current = true; return }
    void syncBests()
    void load()
  }, [load, syncBests]))
  useOnReceived(load)
  useOnNewDay(load)

  const replace = useCallback((program: Program) => setPrograms((ps) => (ps ?? []).map((p) => (p.id === program.id ? program : p))), [])

  return {
    programs, recent, replace, reload: load,
    error: !programs && error ? uiMessage(error) : '',
  }
}
