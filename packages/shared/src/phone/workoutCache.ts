// Every workout in memory: the history rules take all of them, and reading them once is enough
// until one is written.
import './marker'
import type { PhoneWorkout, WorkoutDoc } from './documents'
import type { Doc, Reader, Writer } from './store'

export function workoutCache() {
  let held: Doc<WorkoutDoc>[] | null = null
  // The workouts as the rules read them, built from `held` and the exercises of that moment.
  let built: { docs: readonly Doc<WorkoutDoc>[]; locale: string; list: PhoneWorkout[] } | null = null
  const drop = () => { held = null; built = null }
  return {
    drop,
    kept(docs: readonly Doc<WorkoutDoc>[], locale: string, make: () => PhoneWorkout[]): PhoneWorkout[] {
      if (built?.docs !== docs || built.locale !== locale) built = { docs, locale, list: make() }
      return built.list
    },
    all: async (tx: Reader): Promise<readonly Doc<WorkoutDoc>[]> => (held ??= await tx.list<WorkoutDoc>('workout')),
    /** Runs a write. A change to a workout empties the cache at once, and again when the task is
     *  over, so that nothing read on the way outlives a write that is rolled back. */
    async watching<T>(tx: Writer, task: (tx: Writer) => Promise<T>): Promise<T> {
      let touched = false
      const touch = () => { touched = true; drop() }
      // An exercise, its photo or a choice of tracking changes how the same workouts read.
      let reread = false
      try {
        return await task({
          ...tx,
          put: (doc) => {
            if (doc.kind === 'workout') touch()
            else if (doc.kind === 'exercise' || doc.kind === 'tracking' || doc.kind === 'photo') { reread = true; built = null }
            return tx.put(doc)
          },
          refit: (uid, body) => { touch(); return tx.refit(uid, body) },
          // A uid does not say what it is.
          delete: (uid) => { touch(); return tx.delete(uid) },
        })
      } finally {
        if (touched) drop()
        if (reread) built = null
      }
    },
  }
}
