import { useEffect } from 'react'
import type { Program } from '@lyftr/shared'
import { currentProgram, useProgramChoice } from './currentProgram'
import { client } from './lyftr'

/** The current program, for a page that does not list them all; null until it is known. */
export function useCurrentProgram(): Program | null {
  const known = useProgramChoice((s) => s.listed !== null)
  // Opened by its address, nothing has listed them yet. Failing, the page says nothing of it.
  useEffect(() => { if (!known) client.programAPI.list({ limit: 100 }).catch(() => {}) }, [known])
  return useProgramChoice(currentProgram)
}
