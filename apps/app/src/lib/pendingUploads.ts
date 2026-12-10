import { useMemo } from 'react'
import { apiErrorMessage, i18n, workoutDay, type OutboxEntry } from '@lyftr/shared'
import { useAuthStore, useServerStore, useWorkoutOutbox } from './lyftr'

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
export const countUploads = (entries: OutboxEntry[], serverUrl: string) => {
  const here = entries.filter((e) => e.server_url === serverUrl)
  return {
    waiting: here.filter((e) => e.state === 'pending').length,
    needsFix: here.filter((e) => e.state === 'rejected').length,
  }
}

export function useUploadCounts() {
  const entries = usePendingUploads()
  const serverUrl = useServerStore((s) => s.serverUrl)
  return useMemo(() => countUploads(entries, serverUrl), [entries, serverUrl])
}

export const useCurrentServerUrl = () => useServerStore((s) => s.serverUrl)

export const pendingSummary = (e: OutboxEntry) => {
  const exercises: { sets?: unknown[] }[] = Array.isArray(e.payload.exercises) ? e.payload.exercises : []
  return {
    name: String(e.payload.name ?? e.session.name ?? ''),
    day: workoutDay({ started_at: String(e.payload.started_at ?? e.queued_at), tz_offset_minutes: e.payload.tz_offset_minutes }),
    sets: exercises.reduce((n, ex) => n + (Array.isArray(ex.sets) ? ex.sets.length : 0), 0),
  }
}

export const serverHost = (url: string): string => {
  if (!url) return i18n.t('outbox.defaultServer')
  try { return new URL(url).host || url } catch { return url }
}

// last_error is the raw string the server sent, or "HTTP <status>". It is turned back into
// words here, at display time, by the same function every other failure goes through.
export const outboxReason = (e: OutboxEntry): string => {
  const raw = e.last_error ?? ''
  const status = /^HTTP (\d+)$/.exec(raw)
  const err = status ? { response: { status: Number(status[1]) } } : { response: { status: 400, data: raw ? { error: raw } : undefined } }
  const reason = apiErrorMessage(err, i18n.t('outbox.rejectedFallback'))
  return i18n.t('outbox.rejectedReason', { reason: reason.charAt(0).toUpperCase() + reason.slice(1) })
}
