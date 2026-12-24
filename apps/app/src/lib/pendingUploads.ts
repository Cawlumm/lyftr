import { useMemo, useSyncExternalStore } from 'react'
import { PHONE_OWNER, apiErrorMessage, i18n, type AnyOutboxEntry, type FoodLog, type FoodOutboxEntry, type LogOutboxEntry, type OutboxEntry, type Workout, type WeightLog, type WeightOutboxEntry } from '@lyftr/shared'
import { editQueues, useAuthStore, useLogOutbox, useServerStore, useWorkoutOutbox } from './lyftr'

// The signed-in person's queued workouts, newest start first. Another account's entries stay
// on the device but are never shown here.
export function usePendingUploads(): OutboxEntry[] {
  const userId = useAuthStore((s) => s.user?.id)
  const entries = useWorkoutOutbox((s) => s.entries)
  return useMemo(
    () => entries
      .filter((e) => e.user_id === userId)
      .sort((a, b) => String(b.payload.started_at ?? '').localeCompare(String(a.payload.started_at ?? ''))),
    [entries, userId],
  )
}

// What "waiting to upload" and "needs attention" mean on this server: only this account's
// entries bound for the server the app points at. Another server's entry is not uploading here.
export const countUploads = (entries: AnyOutboxEntry[], serverUrl: string) => {
  const here = entries.filter((e) => e.server_url === serverUrl)
  return {
    waiting: here.filter((e) => e.state === 'pending').length,
    needsFix: here.filter((e) => e.state === 'rejected').length,
  }
}

// The signed-in person's queued weigh-ins and food logs (everything in the log queue is
// theirs to see; another account's stay on the device).
export function useLogUploads(): LogOutboxEntry[] {
  const userId = useAuthStore((s) => s.user?.id)
  const entries = useLogOutbox((s) => s.entries)
  return useMemo(() => entries.filter((e) => e.user_id === userId), [entries, userId])
}

// Both queues and the changes to programs and workouts: what the backoff timer waits on and what
// signing out warns about.
export function useUploadCounts() {
  const edits = useSyncExternalStore(editQueues.subscribe, editQueues.pending, editQueues.pending)
  const workouts = usePendingUploads()
  const logs = useLogUploads()
  const refused = useSyncExternalStore(editQueues.subscribe, editQueues.refused, editQueues.refused).length
  const serverUrl = useServerStore((s) => s.serverUrl)
  return useMemo(() => {
    const { waiting, needsFix } = countUploads([...workouts, ...logs], serverUrl)
    return { waiting: waiting + edits, needsFix: needsFix + refused }
  }, [workouts, logs, serverUrl, edits, refused])
}

export const useCurrentServerUrl = () => useServerStore((s) => s.serverUrl)

/** What a waiting entry of another owner says it waits for. */
export const waitsElsewhere = (url: string): string =>
  url === PHONE_OWNER.server_url ? i18n.t('outbox.waitsForPhone') : i18n.t('outbox.willUploadTo', { host: serverHost(url) })

export const serverHost = (url: string): string => {
  if (!url) return i18n.t('outbox.defaultServer')
  try { return new URL(url).host || url } catch { return url }
}

// last_error is the raw string the server sent, or "HTTP <status>". It is turned back into
// words here, at display time, by the same function every other failure goes through.
export const outboxReason = (e: AnyOutboxEntry): string => {
  const raw = e.last_error ?? ''
  const status = /^HTTP (\d+)$/.exec(raw)
  const err = status ? { response: { status: Number(status[1]) } } : { response: { status: 400, data: raw ? { error: raw } : undefined } }
  const phone = e.server_url === PHONE_OWNER.server_url
  const fallback = e.kind === 'workout.create' ? (phone ? 'outbox.phoneRejectedWorkout' : 'outbox.rejectedFallback')
    : e.kind === 'food.log' ? (phone ? 'outbox.phoneRejectedFood' : 'outbox.rejectedFallbackFood')
      : phone ? 'outbox.phoneRejectedWeight' : 'outbox.rejectedFallbackWeight'
  const reason = apiErrorMessage(err, i18n.t(fallback))
  return i18n.t(phone ? 'outbox.phoneReason' : 'outbox.rejectedReason', { reason: reason.charAt(0).toUpperCase() + reason.slice(1) })
}

// The queued workout shaped as a list row: the same lists draw it. Negative id, so it
// can never be taken for a server workout; exercise details come from the session snapshot.
export const pendingAsWorkout = (e: OutboxEntry): Workout => {
  const sent: any[] = Array.isArray(e.payload.exercises) ? e.payload.exercises : []
  return {
    id: -1,
    name: String(e.payload.name ?? e.session.name ?? ''),
    notes: '',
    duration: Number(e.payload.duration) || 0,
    started_at: String(e.payload.started_at ?? e.queued_at),
    tz_offset_minutes: e.payload.tz_offset_minutes,
    exercises: sent.map((x) => ({ ...x, exercise: e.session.exercises?.find((se) => se.exercise_id === x.exercise_id)?.exercise })),
  } as unknown as Workout
}

const num = (v: unknown) => Number(v) || 0

// A queued food log shaped as a diary row: the amount sheet opens on it. Negative id, so it
// can never be taken for a server entry.
export const pendingAsFoodLog = (e: FoodOutboxEntry): FoodLog => {
  const p = e.payload
  return {
    ...p,
    id: -1,
    calories: num(p.calories),
    protein: num(p.protein),
    carbs: num(p.carbs),
    fat: num(p.fat),
    servings: p.servings == null ? 1 : num(p.servings),
    client_id: e.client_id,
  } as FoodLog
}

export const pendingAsWeightLog = (e: WeightOutboxEntry): WeightLog => ({
  id: -1,
  weight: e.payload.weight,
  notes: typeof e.payload.notes === 'string' ? e.payload.notes : '',
  logged_at: e.payload.logged_at,
  logged_on: e.payload.logged_on,
  client_id: e.client_id,
} as unknown as WeightLog)
