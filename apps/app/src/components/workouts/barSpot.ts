// Where the workout's small bar is on the screen, so the page after the workout can pick it up there.
// It is gone from the screen by the time that page opens, so it is remembered for a moment.
export interface BarSpot {
  /** Its centre in the window, px. */
  x: number
  y: number
  scale: number
  /** How full it is, 0 to 1. */
  load: number
}

const KEEP_MS = 1500
let spot: BarSpot | null = null
let goneAt: number | null = null

export function keepBarSpot(now: BarSpot) {
  spot = now
  goneAt = null
}
export function barGone() {
  goneAt = Date.now()
}
/** Null when the workout had no bar, or it left the screen for another reason a while ago. */
export function lastBarSpot(): BarSpot | null {
  return spot && (goneAt === null || Date.now() - goneAt < KEEP_MS) ? spot : null
}
