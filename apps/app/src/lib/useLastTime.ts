import { useMemo } from 'react'
import type { LastTimes } from '@lyftr/shared'
import { useAuthStore, useLastSets, useServerStore, useWorkoutOutbox, withQueued } from './lyftr'

// lastTimesNow (lyftr.ts) for a screen.
export function useLastTimes(): LastTimes {
  const last = useLastSets((s) => s.last)
  const entries = useWorkoutOutbox((s) => s.entries)
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  return useMemo(() => withQueued(last, entries, userId, serverUrl), [last, entries, userId, serverUrl])
}
