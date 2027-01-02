import { useEffect } from 'react'
import { goesOn } from '@lyftr/shared'
import { shopOwner, useAccess } from '../../shop'
import { hasGoal } from './entrances'
import { loadGoals, useGoalStore } from './store'

/** Whether a goal, or the questions before one, was begun here; null while that is read. */
export function useBegun(): boolean | null {
  const { closed } = useAccess()
  const kept = useGoalStore()
  const owner = shopOwner()
  // Only a closed shop asks: elsewhere this alone is no reason to read them.
  useEffect(() => { if (closed) void loadGoals() }, [closed, owner])
  return kept.ready && kept.owner === owner ? hasGoal(kept) || kept.intro !== null : null
}

/** Whether the goals are there for who is signed in. */
export const useGoalsShown = (): boolean => goesOn(useAccess(), !!useBegun())
