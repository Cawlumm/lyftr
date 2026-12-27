import { useEffect, useState } from 'react'

// How long a signed-in launch waits on the settings read before it stops hiding the app behind
// the loader. A dead or slow network settles a request only at REQUEST_TIMEOUT; the person
// must not stare at a spinner for that long (CLAUDE.md, "Failing Requests").
export const SETTINGS_GATE_GRACE_MS = 2000

// True once `waiting` has been true for the grace period. Drops back to false the moment
// `waiting` ends, so the next wait (another account, a reset) gets its own full grace.
export function useSettingsGateGrace(waiting: boolean, graceMs: number = SETTINGS_GATE_GRACE_MS): boolean {
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (!waiting) {
      setExpired(false)
      return
    }
    const id = setTimeout(() => setExpired(true), graceMs)
    return () => clearTimeout(id)
  }, [waiting, graceMs])
  return waiting && expired
}
