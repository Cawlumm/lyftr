import type { ActiveSessionExercise, ProgramDay } from '../types'
import { liftPictureOf, type LiftPicture } from './liftPicture'
import { setInputs, trackingTypeOf, type TrackingType } from './trackingType'

// The Plan page's due day: each lift as Start would fill it, and the targets the last workout earned.

export interface PlannedLift {
  exerciseId: number
  /** The catalogue's lasting id; absent for a person's own exercise. */
  uid?: string
  name: string
  picture: LiftPicture
  tracking: TrackingType
  /** The sets Start lays out. */
  sets: number
  /** The reps, when every set asks for the same; null otherwise. */
  reps: number | null
  /** The heaviest set's weight in stored pounds; 0 when none is known. */
  weight: number
  /** The weight before the offered one was put on, for the struck figure. */
  was?: number
  /** A lift that counts no reps (a hold, a run): its first set says what it is. */
  first?: { reps: number; weight: number; duration: number; distance: number }
}

export function plannedLifts(exercises: ActiveSessionExercise[], before?: PlannedLift[]): PlannedLift[] {
  return exercises.map((e, i) => {
    const counted = setInputs(trackingTypeOf(e.exercise)).reps
    const sets = e.sets ?? []
    const reps = sets.map((s) => s.actual_reps)
    const weight = Math.max(0, ...sets.map((s) => s.actual_weight || 0))
    const was = before?.[i]?.weight
    const s = sets[0]
    return {
      exerciseId: e.exercise_id,
      ...(e.exercise?.uid && !e.exercise.is_custom ? { uid: e.exercise.uid } : {}),
      name: e.exercise?.name ?? '',
      picture: liftPictureOf(e.exercise),
      tracking: trackingTypeOf(e.exercise),
      sets: sets.length,
      reps: counted && reps.every((r) => r === reps[0]) && reps[0] >= 1 ? reps[0] : null,
      weight,
      ...(was !== undefined && was !== weight ? { was } : {}),
      ...(!counted && s ? { first: { reps: 0, weight: s.actual_weight || 0, duration: s.target_duration ?? 0, distance: s.target_distance ?? 0 } } : {}),
    }
  })
}

export interface Offer {
  /** The program sets whose waiting targets "Put on" takes. */
  setIds: number[]
  lifts: number
  /** The pounds every lift goes up by, when that is one amount; null otherwise. */
  more: number | null
}

/** What the day has waiting: null when there is nothing. */
export function dayOffer(day: ProgramDay): Offer | null {
  const setIds: number[] = []
  const gains: number[] = []
  for (const ex of day.exercises ?? []) {
    const waiting = (ex.sets ?? []).filter((s) => s.id != null && s.suggested_reps != null)
    if (!waiting.length) continue
    setIds.push(...waiting.map((s) => s.id!))
    gains.push(Math.max(...waiting.map((s) => (s.suggested_weight ?? s.target_weight) - s.target_weight)))
  }
  if (!setIds.length) return null
  const one = gains.every((g) => Math.abs(g - gains[0]) < 1e-6) && gains[0] > 0
  return { setIds, lifts: gains.length, more: one ? gains[0] : null }
}

/** The day with those waiting targets taken, as the server's accept does it. */
export function acceptOffer(day: ProgramDay, setIds: number[]): ProgramDay {
  const taken = new Set(setIds)
  return {
    ...day,
    exercises: (day.exercises ?? []).map((ex) => ({
      ...ex,
      sets: (ex.sets ?? []).map((s) => (s.id != null && taken.has(s.id) && s.suggested_reps != null
        ? { ...s, target_reps: s.suggested_reps, target_weight: s.suggested_weight ?? s.target_weight, suggested_reps: undefined, suggested_weight: undefined, suggested_is_pr: undefined }
        : s)),
    })),
  }
}
