// How much hand-holding the workout screens give, from what the app knows: the experience answered
// at onboarding and how many workouts are finished. The one place that decides it.

/** Someone's "first workouts": while fewer than this many are finished. */
export const FIRST_WORKOUTS = 3
/** Someone who said they are new stops being treated as new after about a month of training. */
export const NEW_LIFTER_WORKOUTS = 12

export interface LifterStage {
  /** Gets advice such as how to pick a weight. */
  newLifter: boolean
  /** Their very first workout, or one of the first few. False while the history is unknown. */
  firstWorkout: boolean
  firstWorkouts: boolean
  /** A new lifter in their first workouts: one exercise at a time, the rest folded. */
  guided: boolean
  /** How to do an exercise starts open. */
  howToOpen: boolean
}

// `finished` is null while the history has not been read. Then only the answer counts: someone who
// said they are new gets the help, because help they did not need is folded in a tap, and nobody
// else sees anything appear and vanish.
export function lifterStage(experience: string | undefined, finished: number | null): LifterStage {
  const firstWorkout = finished === 0
  const firstWorkouts = finished !== null && finished < FIRST_WORKOUTS
  const newLifter = experience === 'new'
    ? finished === null || finished < NEW_LIFTER_WORKOUTS
    // Never asked, or skipped: the starter plan assumes a new lifter, and so do the first workouts.
    : !experience && firstWorkouts
  const early = finished === null || firstWorkouts
  return { newLifter, firstWorkout, firstWorkouts, guided: newLifter && early, howToOpen: newLifter && (finished === null || firstWorkout) }
}
