import { useLastSets, useSettingsStore, useWorkoutSession } from './lyftr'
import { useLastTimes } from './useLastTime'
import { useSessionLifter } from './useSessionLifter'

/**
 * Whether an exercise of the workout is shown before its first set: a new lifter's first workouts,
 * once for each exercise they have never done. The list shows every exercise anyway.
 */
export function useLookAt() {
  const { guided, firstWorkout } = useSessionLifter()
  const list = useSettingsStore((s) => s.settings.workout_layout === 'list')
  const lastTimes = useLastTimes()
  const known = useLastSets((s) => s.known) || firstWorkout
  return ({ session }: Pick<ReturnType<typeof useWorkoutSession.getState>, 'session'>, i: number): boolean => {
    const row = session?.exercises[i]
    return !!row && guided && known && !list && !lastTimes[row.exercise_id] &&
      !session!.looked?.includes(row.exercise_id) && !row.sets.some((s) => s.completed || s.timer_started_at != null)
  }
}

/** Whether the exercise the workout is on is being looked at first. */
export function useLookFirst(): boolean {
  const lookAt = useLookAt()
  return useWorkoutSession((s) => lookAt(s, s.gymExIdx))
}

/** When the workout's clock began; undefined while the first exercise is only being looked at. */
export function useClockStart(): string | undefined {
  const looking = useLookFirst()
  return useWorkoutSession(({ session }) =>
    looking && !session?.looked?.length && !session?.exercises.some((ex) => ex.sets.some((s) => s.completed)) ? undefined : session?.started_at)
}
