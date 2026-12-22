import { useEffect } from 'react'
import { outboxBackoffMs, reconcileSessionWithOutbox } from '@lyftr/shared'
import { flushOutbox, useAuthStore, useLogOutbox, useSettingsStore, useWorkoutOutbox, useWorkoutSession } from './lyftr'
import { useUploadCounts } from './pendingUploads'
import { isForeground, onForeground } from './outboxTriggers'

// Mounted once from the root layout. Decides WHEN the outbox tries; the store decides what
// to send. Triggers: app start and becoming signed in, the app returning to the front, and a
// backoff timer while it stays in front with something waiting. Finish, any successful API
// response (client onReachable) and Upload now / pull-to-refresh call flushOutbox themselves.
export function useOutboxTriggers() {
  const authed = useAuthStore((s) => s.isAuthenticated)
  const workoutsReady = useWorkoutOutbox((s) => s.isHydrated)
  const logsReady = useLogOutbox((s) => s.isHydrated)
  const outboxReady = workoutsReady && logsReady
  const sessionReady = useWorkoutSession((s) => s.isHydrated)
  // A parked session restored after sign-in may already be queued, so its id is a trigger too.
  const sessionId = useWorkoutSession((s) => s.session?.client_id)
  // Only this account's entries for this server: another account's must not run the loop.
  const unsavedOnboarding = useSettingsStore((s) => s.onboardingPending)
  const waiting = useUploadCounts().waiting > 0 || unsavedOnboarding

  // A session still live whose id is already queued was finished and queued, then the app
  // died before the session cleared. Drop it so it cannot be finished twice.
  useEffect(() => {
    if (workoutsReady && sessionReady) reconcileSessionWithOutbox(useWorkoutSession, useWorkoutOutbox)
  }, [workoutsReady, sessionReady, sessionId])

  useEffect(() => {
    if (!authed || !outboxReady) return
    void flushOutbox()
    return onForeground(() => { void flushOutbox() })
  }, [authed, outboxReady])

  // Onboarding just finished, or found waiting at launch, goes out at once.
  useEffect(() => {
    if (authed && outboxReady && unsavedOnboarding) void flushOutbox()
  }, [authed, outboxReady, unsavedOnboarding])

  useEffect(() => {
    if (!authed || !outboxReady || !waiting) return
    let failures = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const schedule = () => {
      timer = setTimeout(async () => {
        if (stopped) return
        if (isForeground()) {
          const r = await flushOutbox()
          failures = r && (r.sent > 0 || !r.stopped) ? 0 : failures + 1
        }
        if (!stopped) schedule()
      }, outboxBackoffMs(failures))
    }
    schedule()
    return () => { stopped = true; clearTimeout(timer) }
  }, [authed, outboxReady, waiting])
}
