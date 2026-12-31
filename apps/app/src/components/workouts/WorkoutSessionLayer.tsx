import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { haptic } from '../../lib/haptics'
import { useSessionKeepAwake } from '../../lib/keepAwake'
import { DiscardedToast } from './DiscardedToast'
import { ExactAlarmAfterWorkout } from './ExactAlarmAfterWorkout'
import { KeepAwakeNotice, publishKeepAwake } from './KeepAwakeNotice'
import { RestBuzzOffer } from './RestBuzzOffer'
import { useWorkoutSession } from '../../lib/lyftr'
import { preloadFinish, preloadPlatePage } from '../../lib/preloadRoutes'
import { useRestAlertTap } from '../../lib/useRestAlertTap'
import { useRestTimer } from '../../hooks/useRestTimer'

// The buzz the moment rest hits zero: you're not looking at the screen mid-rest. None for a rest
// that ran out while the app was away: a late buzz says nothing. ISOLATED in its own null-rendering
// leaf: useRestTimer ticks (setState every ~300ms), and if that tick lived on WorkoutSessionLayer it
// would re-render <GymModeWorkout/> every tick. Here the tick only re-renders this leaf.
const LATE_MS = 2000
function RestOverHaptic() {
  const { done } = useRestTimer()
  const prevDone = useRef(false)
  useEffect(() => {
    const endsAt = useWorkoutSession.getState().restEndsAt
    if (done && !prevDone.current && endsAt != null && Date.now() - endsAt < LATE_MS && AppState.currentState !== 'background') haptic.restOver()
    prevDone.current = done
  }, [done])
  return null
}

// Always-mounted session UI layer. A minimised workout is shown by the bar (shell/LiveWorkout).
// The gym overlay itself is NOT here — it renders inside the
// workouts/active screen so it sits ABOVE the tab bar (leaving tabs tappable to leave a
// running session), not over the whole device. Being a single always-mounted instance,
// this layer owns the session-wide native effects (keep-awake + rest-over haptic) so
// those fire exactly once rather than per banner or plate. It deliberately does NOT
// subscribe to the ticking rest timer (that lives in the RestOverHaptic leaf).
export function WorkoutSessionLayer() {
  // A boolean: this layer is always mounted, and only cares whether a workout is running.
  const hasSession = useWorkoutSession((s) => s.session !== null)
  useRestAlertTap()

  // Keep the screen on for the duration of an active session (logging between sets can
  // leave it idle past the lock timeout). Released as soon as the session ends. On web
  // this can be unavailable (plain HTTP), in which case the user is told once per session.
  const screenMaySleep = useSessionKeepAwake(hasSession)
  useEffect(() => { publishKeepAwake(hasSession, screenMaySleep) }, [hasSession, screenMaySleep])

  // A workout ends on a page of its own, with pictures that have to be there.
  // Asked for at the first ticked set, not at the start: a browser would make the workout's own code
  // wait behind them. A workout with nothing ticked has no finish screen.
  const ticked = useWorkoutSession((s) => !!s.session?.exercises.some((e) => e.sets.some((set) => set.completed)))
  useEffect(() => { if (ticked) preloadFinish() }, [ticked])
  useEffect(() => { if (hasSession) preloadPlatePage() }, [hasSession])

  return (
    <>
      {hasSession ? <RestOverHaptic /> : null}
      {hasSession ? <RestBuzzOffer /> : null}
      <ExactAlarmAfterWorkout />
      <KeepAwakeNotice />
      <DiscardedToast />
    </>
  )
}
