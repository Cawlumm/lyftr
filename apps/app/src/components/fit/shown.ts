import { goesOn } from '@lyftr/shared'
import { shopOwner, useAccess } from '../../shop'
import { useTrySettings } from '../../shop/trySettings'
import { useFitKept, useFitStore } from './store'

/** Whether a week was ever changed here; null while that is read. */
export function useBegun(): boolean | null {
  const kept = useFitKept()
  const read = useFitStore((s) => s.owner !== null && s.owner === shopOwner())
  return read ? kept.weeks.length > 0 : null
}

/** Whether "Change this week" is there for who is signed in. */
export function useFitShown(): boolean {
  const tried = useTrySettings((s) => s.fit)
  return goesOn(useAccess(), !!useBegun()) && tried
}
