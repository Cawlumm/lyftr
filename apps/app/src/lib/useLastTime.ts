import { useMemo } from 'react'
import { lastTimesOfPayload, mergeLastTimes, type LastTimes, type OutboxEntry, type SessionOwner } from '@lyftr/shared'
import { useAuthStore, useLastSets, useServerStore, useWorkoutOutbox } from './lyftr'

// What the server last said, under what this phone has finished and not yet uploaded.
function withQueued(last: LastTimes, entries: OutboxEntry[], owner: SessionOwner): LastTimes {
  const queued = entries.filter((e) => e.state === 'pending' && e.user_id === owner.user_id && e.server_url === owner.server_url)
  return mergeLastTimes(last, queued.flatMap((e) => lastTimesOfPayload(e.payload)))
}

const owner = (userId: number | undefined, serverUrl: string): SessionOwner => ({ user_id: userId ?? -1, server_url: serverUrl })

// For a start: read as the tap happens.
export const lastTimesNow = (): LastTimes =>
  withQueued(useLastSets.getState().last, useWorkoutOutbox.getState().entries,
    owner(useAuthStore.getState().user?.id, useServerStore.getState().serverUrl))

// For a screen.
export function useLastTimes(): LastTimes {
  const last = useLastSets((s) => s.last)
  const entries = useWorkoutOutbox((s) => s.entries)
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  return useMemo(() => withQueued(last, entries, owner(userId, serverUrl)), [last, entries, userId, serverUrl])
}
