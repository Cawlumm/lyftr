import { newBestSets } from '@lyftr/shared'
import { useBests, useSettingsStore, useWorkoutSession } from '../../../lib/lyftr'
import { useMotion } from '../../../lib/useMotion'

/** `still`: nothing moves. `less`: only the ordinary set's small drop, also asked for in Settings. */
export function useGymMotion(): { still: boolean; less: boolean } {
  const { reduced } = useMotion()
  const asked = useSettingsStore((s) => !!s.settings.less_motion)
  return { still: reduced, less: reduced || asked }
}

type Session = ReturnType<typeof useWorkoutSession.getState>['session']
type Bests = ReturnType<typeof useBests.getState>['bests']

export const newBestsOf = (session: Session, bests: Bests) =>
  session && bests ? newBestSets(session, (id) => bests.find((b) => b.exercise_id === id)) : new Set<string>()

/** Whether this set wears the cream of a new best. One boolean, so a row redraws only when it changes. */
export const useIsNewBest = (key: string): boolean => {
  const bests = useBests((s) => s.bests)
  return useWorkoutSession((s) => newBestsOf(s.session, bests).has(key))
}
