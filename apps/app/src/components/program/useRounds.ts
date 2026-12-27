import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import type { ProgramRounds } from '@lyftr/shared'
import { client, useServerInfo } from '../../lib/lyftr'

/** The program's earlier rounds; null until they come, and for a server that does not say. */
export function useRounds(id: number): ProgramRounds | null {
  const info = useServerInfo()
  const can = !!info?.program_rounds
  const [rounds, setRounds] = useState<ProgramRounds | null>(null)
  // Every time the page is come back to, as the program is.
  useFocusEffect(useCallback(() => {
    if (!can) return
    let gone = false
    // Without them the wall holds the round of now.
    client.programAPI.rounds(id, { limit: 52 }).then((r) => { if (!gone && Array.isArray(r?.rounds)) setRounds(r) }, () => {})
    return () => { gone = true }
  }, [can, id]))
  return rounds
}
