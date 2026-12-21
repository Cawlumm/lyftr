import { create } from 'zustand'
import type { SessionOwner, Workout } from '../types'
import { NEW_LIFTER_WORKOUTS } from '../utils/lifterStage'

// What the app knows about how much this account has trained, held in memory so a workout that
// starts (or is on screen) never has to wait for a request to know whether it is the first one.
export interface TrainingHistoryStore {
  /** Workouts finished, the queued ones included; exact below NEW_LIFTER_WORKOUTS, a lower bound past it. null: not known. */
  finished: number | null
  /** Exercises a weight was ever logged for, in the workouts read so far. */
  weighted: ReadonlySet<number>
  /** Workouts finished on this device since the app opened: a screen's list is outdated once it grows. */
  finishes: number
  /** Reads the latest few workouts. A failed read changes nothing. */
  refresh: () => Promise<void>
  /** Takes a list another screen already loaded: the newest workouts, unfiltered. */
  learn: (latest: Workout[]) => void
  /** A workout was just finished, saved or queued. */
  noteFinished: () => void
  reset: () => void
}

export interface TrainingHistoryDeps {
  list: (limit: number) => Promise<Workout[]>
  owner: () => SessionOwner | null
  /** Finished workouts still waiting to upload for the signed-in account. */
  queued: () => number
}

const ownerKey = (o: SessionOwner | null) => (o ? `${o.user_id}@${o.server_url}` : null)

export function createTrainingHistory(deps: TrainingHistoryDeps) {
  return create<TrainingHistoryStore>((set, get) => ({
    finished: null,
    weighted: new Set<number>(),
    finishes: 0,

    refresh: async () => {
      const me = ownerKey(deps.owner())
      if (!me) return
      try {
        const latest = await deps.list(NEW_LIFTER_WORKOUTS)
        if (ownerKey(deps.owner()) === me && Array.isArray(latest)) get().learn(latest)
      } catch {
        // Unknown stays unknown.
      }
    },

    // Never counts down: an answer that left before a finish landed would call the next workout the first.
    learn: (latest) => set((s) => {
      const weighted = new Set(s.weighted)
      for (const w of latest) {
        for (const ex of w.exercises ?? []) if ((ex.sets ?? []).some((x) => x.weight > 0)) weighted.add(ex.exercise_id)
      }
      return { weighted, finished: Math.max(s.finished ?? 0, latest.length + deps.queued()) }
    }),

    noteFinished: () => set((s) => ({ finished: s.finished === null ? null : s.finished + 1, finishes: s.finishes + 1 })),

    reset: () => set({ finished: null, weighted: new Set() }),
  }))
}
