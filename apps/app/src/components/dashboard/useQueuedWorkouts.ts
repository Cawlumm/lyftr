import { useEffect, useMemo, useRef, useState } from 'react'
import type { OutboxEntry, Workout } from '@lyftr/shared'
import { useCurrentServerUrl, usePendingUploads } from '../../lib/pendingUploads'

const without = (entries: OutboxEntry[], others: OutboxEntry[]) => entries.filter((e) => !others.some((o) => o.client_id === e.client_id))
const instant = (at: unknown) => Date.parse(String(at ?? ''))

// The finished workouts Home counts beside the server's list: the ones waiting to upload. One that
// leaves the queue is still counted until `reload` has brought the list it is now in; when that read
// fails it stays counted, because the workout was done. One the server has while its answer was lost
// is in both places and is left out here. Responses carry no client_id, so the start tells.
export function useQueuedWorkouts(listed: Workout[], reload: () => Promise<void>): OutboxEntry[] {
  const serverUrl = useCurrentServerUrl()
  const uploads = usePendingUploads()
  const pending = useMemo(() => uploads.filter((e) => e.server_url === serverUrl), [uploads, serverUrl])
  const seen = useRef(pending)
  const [held, setHeld] = useState<OutboxEntry[]>([])
  // Read during render, so there is no frame in which it is in neither.
  const leaving = without(seen.current, pending)

  useEffect(() => {
    const left = without(seen.current, pending)
    seen.current = pending
    if (left.length === 0) return
    setHeld((h) => [...h, ...left])
    reload().then(() => setHeld((h) => without(h, left)), () => {})
  }, [pending, reload])

  const starts = new Set(listed.map((w) => instant(w.started_at)))
  return [...pending, ...without(held, pending), ...without(leaving, held)].filter((e) => !starts.has(instant(e.payload.started_at)))
}
