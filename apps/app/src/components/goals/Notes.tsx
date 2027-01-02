// What the climb says above its button: one thing at a time, in the order given.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useFocusEffect } from 'expo-router'
import { keep, useGoalStore, type Kept } from './store'

export interface Note { id: string; node: ReactNode }

/** The first one not shown on an earlier visit, or the first of all once every one has been. */
export const noteToShow = (notes: readonly Note[], seen: readonly string[]): Note | undefined =>
  notes.find((n) => !seen.includes(n.id)) ?? notes[0]

const idsOf = (read: Kept['read'], round: string) => (read?.round === round ? read.ids : [])

/** An answered note leaves the list and the next one takes its place. One that asks nothing gives
 *  way at the next visit, and after the last they start over, so none is gone for good. `round`
 *  names what the notes are about: with a new session they start again from the first. */
export function ClimbNote({ notes, round }: { notes: readonly Note[]; round: string }) {
  // What earlier visits showed, as it was when this one began.
  const [read, setRead] = useState(() => useGoalStore.getState().read)
  // Read again on leaving, not on arriving: the web tells of a focus after the first note is up.
  useFocusEffect(useCallback(() => () => setRead(useGoalStore.getState().read), []))
  const before = idsOf(read, round)
  const shown = noteToShow(notes, before)
  const id = shown?.id
  const again = notes.every((n) => before.includes(n.id))
  useEffect(() => {
    if (!id) return
    const ids = idsOf(useGoalStore.getState().read, round)
    if (again) keep({ read: { round, ids: [id] } })
    else if (!ids.includes(id)) keep({ read: { round, ids: [...ids, id] } })
    // Only a note newly on screen is recorded: `again` changing says nothing new was shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, round, read])
  return shown?.node ?? null
}
