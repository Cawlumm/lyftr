import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import {
  applyWorkoutChange, createWriteQueue, editableWorkout, sendWorkoutChange, undoOfWorkoutChange,
  type EditableWorkout, type UiMessage, type WorkoutChange, type WorkoutSummary, type WriteQueue,
} from '@lyftr/shared'
import { client, useAuthStore, useServerInfo } from '../../../lib/lyftr'
import { useCurrentServerUrl } from '../../../lib/pendingUploads'

/** How often changes waiting for signal are tried again while the page is up. */
export const RETRY_MS = 15_000

type Queue = WriteQueue<EditableWorkout, WorkoutChange>

// A queue outlives its page, so changes waiting for signal are not lost by leaving it. One for each
// workout of each account and server.
const queues = new Map<string, { queue: Queue; parts: { on: boolean } }>()

export const forgetWorkoutQueues = () => queues.clear()

export interface Undo { id: number; change: WorkoutChange; back: WorkoutChange }

/** A finished workout, read once and changed one part at a time. */
export function useWorkoutEdits(id: number) {
  const owner = `${useAuthStore((s) => s.user?.id)}@${useCurrentServerUrl()}:${id}`
  const info = useServerInfo()
  const [queue, setQueue] = useState<Queue | null>(() => queues.get(owner)?.queue ?? null)
  const [error, setError] = useState<UiMessage | null>(null)
  const [loading, setLoading] = useState(true)
  const [retryKey, setRetryKey] = useState(0)
  const [summary, setSummary] = useState<WorkoutSummary | null>(null)
  const [undo, setUndo] = useState<Undo | null>(null)
  const counted = useRef(0)

  const parts = !!info?.workout_edits
  const held = queues.get(owner)
  if (held) held.parts.on = parts

  const read = useCallback(async () => {
    const workout = editableWorkout(await client.workoutAPI.get(id))
    let entry = queues.get(owner)
    // Changes still waiting name rows by the keys they have; a fresh read would rename a row added since.
    if (entry) { if (!entry.queue.state().pending) entry.queue.adopt(workout) }
    else {
      const flags = { on: false }
      entry = {
        parts: flags,
        queue: createWriteQueue<EditableWorkout, WorkoutChange>({
          doc: workout,
          apply: applyWorkoutChange,
          send: (doc, change) => sendWorkoutChange(client.workoutAPI, doc, change, flags.on),
        }),
      }
      queues.set(owner, entry)
    }
    setQueue(entry.queue)
  }, [id, owner])

  useEffect(() => {
    let gone = false
    setError(null)
    setLoading(true)
    read().then(
      () => { if (!gone) setLoading(false) },
      (cause) => { if (!gone) { setError({ key: 'errors.unknown', cause }); setLoading(false) } },
    )
    return () => { gone = true }
  }, [read, retryKey])

  const subscribe = useCallback((l: () => void) => queue?.subscribe(l) ?? (() => {}), [queue])
  const state = useSyncExternalStore(subscribe, () => queue?.state() ?? null, () => queue?.state() ?? null)

  // Which sets were bests is the server's to say, and an edit can change it.
  const summaries = !!info?.workout_summaries
  const sent = state && !state.pending ? state.confirmed : null
  useEffect(() => {
    if (!summaries || !sent) return
    let gone = false
    // Without it the page stands with no plate marked.
    client.workoutAPI.summary(id).then((s) => { if (!gone) setSummary(s) }, () => {})
    return () => { gone = true }
  }, [summaries, sent, id])

  const change = useCallback((next: WorkoutChange, undoable = true) => {
    if (!queue) return
    const back = undoable ? undoOfWorkoutChange(queue.state().view, next) : null
    counted.current += 1
    setUndo(back ? { id: counted.current, change: next, back } : null)
    queue.push(next)
  }, [queue])

  const takeBack = useCallback(() => {
    if (!undo || !queue) return
    queue.push(undo.back)
    setUndo(null)
  }, [undo, queue])

  const waiting = !!state?.waiting
  useEffect(() => {
    if (!waiting || !queue) return
    const timer = setInterval(queue.retry, RETRY_MS)
    const active = AppState.addEventListener('change', (s) => { if (s === 'active') queue.retry() })
    return () => { clearInterval(timer); active?.remove() }
  }, [waiting, queue])
  useFocusEffect(useCallback(() => { queue?.retry() }, [queue]))

  // A refused change is not one to take back.
  const failed = state?.failure
  useEffect(() => { if (failed) setUndo(null) }, [failed])

  return useMemo(() => ({
    workout: state?.view ?? null,
    loading: loading && !state,
    error: state ? null : error,
    reload: () => setRetryKey((k) => k + 1),
    bests: summary?.bests ?? [],
    change,
    undo,
    takeBack,
    closeUndo: () => setUndo(null),
    waiting,
    failure: state?.failure ?? null,
    dismiss: () => queue?.dismiss(),
    retry: () => queue?.retry(),
    /** True once every change is answered; false while some wait for signal. */
    settled: () => queue?.settled() ?? Promise.resolve(true),
    forget: () => { queues.delete(owner) },
  }), [state, loading, error, summary, change, undo, takeBack, waiting, queue, owner])
}
