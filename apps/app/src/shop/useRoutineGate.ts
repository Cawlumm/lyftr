import { useCallback, useRef } from 'react'
import { limitMayApply, mayMakeNewExercise, mayMakeNewRoutine, useAccess, useSentLimits } from '.'
import { openPro } from './free'
import { useWarmPro } from './warmPro'

// Where the last answer is no "not Pro", `make` runs at once; else it is checked, and past the limit
// `full` runs instead.
function useGate(what: 'programs' | 'exercises'): (may: () => Promise<boolean>, make: () => void, full: () => void) => void {
  // Has the store's answer read by the time anything is pressed.
  const { pro } = useAccess()
  const limit = useSentLimits()[what]
  useWarmPro(pro === false && limit != null)
  const asking = useRef(false)
  return useCallback((may, make, full) => {
    if (!limitMayApply(what)) return make()
    if (asking.current) return
    asking.current = true
    void may().then((yes) => (yes ? make() : full())).finally(() => { asking.current = false })
  }, [what])
}

/** Wraps the ways a routine is made by hand. Past the limit the Pro page opens instead. */
export function useRoutineGate(): (make: () => void, starter?: boolean) => void {
  const gate = useGate('programs')
  return useCallback((make, starter) => gate(() => mayMakeNewRoutine(starter), make, () => openPro('limit')), [gate])
}

/** Wraps the ways an exercise is made by hand. `full`: what to do past the limit, if not open the Pro page. */
export function useExerciseGate(): (make: () => void, full?: () => void) => void {
  const gate = useGate('exercises')
  return useCallback((make, full = () => openPro('exercises')) => gate(mayMakeNewExercise, make, full), [gate])
}
