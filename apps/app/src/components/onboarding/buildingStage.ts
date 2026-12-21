// The beats of the building screen, in order. One number drives both the bar and the caption, so
// they cannot disagree: the timeline (buildTimeline.ts) says which beat it is, everything else draws it.
export const BEAT = { bare: 0, largeLeft: 1, largeRight: 2, smallLeft: 3, smallRight: 4, hold: 5, lift: 6 } as const
export type Beat = (typeof BEAT)[keyof typeof BEAT]
export const LAST_BEAT: Beat = BEAT.lift

export type PlateName = 'largeLeft' | 'largeRight' | 'smallLeft' | 'smallRight'

// The beat on which each plate goes on. A plate stays on from then, through a failure and a retry.
export const PLATE_BEAT: Record<PlateName, Beat> = {
  largeLeft: BEAT.largeLeft,
  largeRight: BEAT.largeRight,
  smallLeft: BEAT.smallLeft,
  smallRight: BEAT.smallRight,
}

export function plateIsOn(plate: PlateName, beat: Beat): boolean {
  return beat >= PLATE_BEAT[plate]
}
