// Every workout in memory: the history rules take all of them, and reading them once is enough
// until one is written.
import './marker'
import type { WorkoutDoc } from './documents'
import type { Doc, Reader, Writer } from './store'

export function workoutCache() {
  let held: Doc<WorkoutDoc>[] | null = null
  const drop = () => { held = null }
  return {
    drop,
    all: async (tx: Reader): Promise<readonly Doc<WorkoutDoc>[]> => (held ??= await tx.list<WorkoutDoc>('workout')),
    /** Runs a write. A change to a workout empties the cache at once, and again when the task is
     *  over, so that nothing read on the way outlives a write that is rolled back. */
    async watching<T>(tx: Writer, task: (tx: Writer) => Promise<T>): Promise<T> {
      let touched = false
      const touch = () => { touched = true; drop() }
      try {
        return await task({
          ...tx,
          put: (doc) => { if (doc.kind === 'workout') touch(); return tx.put(doc) },
          // A uid does not say what it is.
          delete: (uid) => { touch(); return tx.delete(uid) },
        })
      } finally {
        if (touched) drop()
      }
    },
  }
}
