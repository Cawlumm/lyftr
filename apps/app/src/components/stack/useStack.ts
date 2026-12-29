import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { trainingWeeks, workoutDay, type Workout } from '@lyftr/shared'
import { useHistoryChanges } from '../../lib/historyChanges'
import { client } from '../../lib/lyftr'

/** A plate for every day trained. */
export const platesOf = (trained: string[], today: string): number => trainingWeeks({ trained, today, numbers: [] }).plates

const PAGE = 400
const MOST_PAGES = 40

// Home holds the newest workouts only, and every day ever trained is a plate. Null until all of them
// are known; with no answer, what there is has to do. Read again only once something has changed: on the
// page's next load, or at once while it is in front.
export function useOlderDays(workouts: Workout[], more: boolean, owner: number | undefined): string[] | null {
  const [older, setOlder] = useState<{ owner?: number; days: string[] } | null>(null)
  const changes = useHistoryChanges((s) => s.count)
  const read = useRef('')
  const inFront = useRef(true)
  useFocusEffect(useCallback(() => {
    inFront.current = true
    return () => { inFront.current = false }
  }, []))
  useEffect(() => {
    const state = `${owner} ${changes} ${workouts.map((w) => `${w.id}@${workoutDay(w)}`).join()}`
    if (!more || !inFront.current || state === read.current) return
    let gone = false
    void (async () => {
      const days: string[] = []
      let all = false
      try {
        for (let page = 0; page < MOST_PAGES; page++) {
          const rows = await client.workoutAPI.summaries({ offset: page * PAGE, limit: PAGE })
          days.push(...(rows ?? []).map((r) => r.day))
          if ((rows ?? []).length < PAGE) break
        }
        all = true
      } catch { /* What was read so far. */ }
      if (gone) return
      if (all) read.current = state
      // Half an answer is less than what an earlier one gave.
      setOlder((held) => (!all && held?.owner === owner ? held : { owner, days }))
    })()
    return () => { gone = true }
  }, [workouts, changes, more, owner])
  if (!more) return []
  return older && older.owner === owner ? older.days : null
}
