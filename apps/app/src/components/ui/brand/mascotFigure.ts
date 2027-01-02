import type { BrandKey } from './index'

/** The mascot's pictures: each is one pose. */
export type MascotPose = Extract<BrandKey, `mascot${string}`>

/** Shares of the picture's side: the bounds of its opaque pixels, and the middle and width of its feet. */
export interface MascotBox {
  left: number
  right: number
  top: number
  bottom: number
  feetCenter: number
  feetWidth: number
}

const box = (left: number, right: number, top: number, bottom: number, feetCenter: number, feetWidth: number): MascotBox => ({ left, right, top, bottom, feetCenter, feetWidth })

// Where the figure stands inside each square picture. Every screen that places him reads these, so
// new art means a new file in assets/brand and new numbers here.
export const MASCOT_FIGURE: Record<MascotPose, MascotBox> = {
  mascotBuddy: box(0.058, 0.854, 0.042, 0.945, 0.483, 0.451),
  mascotKey: box(0.078, 0.922, 0.039, 0.944, 0.554, 0.433),
  mascotPlate: box(0.198, 0.802, 0.041, 0.944, 0.5, 0.418),
  mascotBoard: box(0.178, 0.82, 0.041, 0.946, 0.476, 0.41),
  mascotLens: box(0.15, 0.85, 0.046, 0.946, 0.48, 0.433),
  mascotPlug: box(0.037, 0.963, 0.041, 0.944, 0.495, 0.416),
  mascotScale: box(0.035, 0.965, 0.067, 0.944, 0.488, 0.501),
  mascotWalk1: box(0.244, 0.796, 0.059, 0.944, 0.497, 0.423),
  mascotWalk2: box(0.193, 0.815, 0.041, 0.915, 0.497, 0.423),
  mascotWalk3: box(0.144, 0.856, 0.059, 0.926, 0.497, 0.423),
  mascotParty: box(0.241, 0.759, 0.039, 0.944, 0.5, 0.404),
  mascotLookup: box(0.137, 0.865, 0.063, 0.946, 0.521, 0.433),
  mascotPacket: box(0.2, 0.8, 0.039, 0.946, 0.498, 0.411),
  mascotBowl: box(0.08, 0.92, 0.041, 0.944, 0.567, 0.43),
  mascotRest: box(0.081, 0.917, 0.041, 0.944, 0.498, 0.758),
  mascotFlex: box(0.031, 0.969, 0.089, 0.978, 0.499, 0.383),
  mascotJump: box(0.039, 0.961, 0.035, 0.954, 0.499, 0.58),
  mascotWin: box(0.036, 0.964, 0.117, 0.964, 0.55, 0.45),
}

/** The waving picture's own, which Welcome and the walk to sign-in are placed by. */
export const MASCOT_FIGURE_W = MASCOT_FIGURE.mascotBuddy.right - MASCOT_FIGURE.mascotBuddy.left
export const MASCOT_FIGURE_H = MASCOT_FIGURE.mascotBuddy.bottom - MASCOT_FIGURE.mascotBuddy.top
