// Every tuning number of the building bar's motion, in one place. Edit a number here to tune the
// feel; nothing else in BuildingBar.tsx or buildTimeline.ts holds one for these moves.
//
// Directions: rotation is in degrees, positive = clockwise on screen (the right end goes down), so
// "left end dips" is a negative angle. Distances are px, up is negative.

export const BAR_MOTION = {
  // The bar rocks like a real barbell as plates go on: the plate that lands first (left) tips its
  // end down, the matching right plate levels it out with one visible bounce past level.
  tilt: {
    // Degrees the bar rests at after a left plate lands (its own end is down). Large = heavier.
    largeDeg: 3.5,
    smallDeg: 2.2,
    // Spring into the tilt: underdamped, so it overshoots once (about 27%) and settles.
    // Lower damping = bouncier, higher stiffness = quicker.
    into: { damping: 10, stiffness: 170, mass: 1 },
    // Spring back to level when the right plate lands: more bounce, so it swings about 1.5 deg
    // past level toward the right end before it settles at 0.
    level: { damping: 7, stiffness: 170, mass: 1 },
  },
  // The whole bar sinks a little when a plate seats (the weight arriving). Times the old value 1.5.
  dip: { largePx: 5, smallPx: 3, inMs: 60, outMs: 120 },
  // The celebration after the breathing hold: three hops, each lower than the last.
  finish: {
    // Height of each hop, px up. Decays so it reads as a bouncing weight coming to rest.
    hopsPx: [22, 14, 7],
    // Time going up (ease out) and coming down (ease in, like falling) per hop, ms.
    upMs: [200, 170, 140],
    downMs: [180, 150, 120],
    // On each landing the bar squashes: wider and flatter, then back. Times a per-hop strength.
    squash: { scaleX: 1.03, scaleY: 0.96, inMs: 40, outMs: 50, strength: [1, 0.7, 0.45] },
    // A small side-to-side wobble during hop 1 only: swings to -deg on the way up, to +deg on the
    // way down, then back to level. Degrees.
    wobbleDeg: 2,
    // The quiet after the last landing before the screen moves on to the plan, ms.
    restMs: 220,
  },
  // Hard limits the numbers above must respect (a test holds them to it).
  caps: { rotationDeg: 5, scale: 1.04 },
} as const

export interface FinishPlan {
  /** Ms from the start of the finish to each landing. */
  landingsAt: number[]
  /** Ms from the start of the finish to the end of the last squash. */
  motionMs: number
  /** Whole beat: the motion plus the rest. This is how long the lift beat lasts. */
  beatMs: number
}

// Derived from the numbers above so the timeline and the animation cannot disagree.
export function finishPlan(): FinishPlan {
  const { hopsPx, upMs, downMs, squash, restMs } = BAR_MOTION.finish
  const landingsAt: number[] = []
  let t = 0
  for (let i = 0; i < hopsPx.length; i++) {
    t += upMs[i] + downMs[i]
    landingsAt.push(t)
  }
  const motionMs = t + squash.inMs + squash.outMs
  return { landingsAt, motionMs, beatMs: motionMs + restMs }
}

export const FINISH_BEAT_MS = finishPlan().beatMs
