// Everything he does is one entry here. A move is read off one clock on the UI thread (sample), so it
// costs nothing while he is not moving. Times are ms from its start.

/** [ms, x, y]: where the eyes are, -1 to 1. */
type Look = readonly [number, number, number]
/** [ms, lift, tilt]: brows up (1) or down (-1), and turned in (worry, effort) or out. */
type Brows = readonly [number, number, number]
/** [ms, lift, squash, lean]: off the ground in shares of his picture, shorter (+) or taller (-), degrees. */
type Body = readonly [number, number, number, number]

export type EyeState = 'half' | 'closed' | 'happy' | 'open'
export type MouthState = 'o' | 'smile'

export interface Move {
  ms: number
  /** [from, to, state] */
  eyes?: readonly (readonly [number, number, EyeState])[]
  mouth?: readonly (readonly [number, number, MouthState])[]
  look?: readonly Look[]
  brows?: readonly Brows[]
  body?: readonly Body[]
  /** Drawn movement played over him, where it exists and his pose leads to it. */
  frames?: string
  /** His one big jump: it goes as high as the place allows (AIR), not only up to it. */
  big?: boolean
}

/** The highest he goes in each place, shares of his picture. Home has words above him and little room. */
export const AIR = { home: 0.07, finish: 0.18, best: 0.16, other: 0.11 } as const

const BLINK = [[0, 40, 'half'], [40, 110, 'closed'], [110, 190, 'half']] as const

export const MOVES = {
  // Fidgets: small, and picked at random while he waits.
  blink: { ms: 190, eyes: BLINK },
  blinkTwice: { ms: 460, eyes: [...BLINK, [270, 310, 'half'], [310, 370, 'closed'], [370, 460, 'half']] },
  // What is next is below him: he looks down at it, then back to you.
  glanceDown: { ms: 1700, eyes: BLINK, look: [[0, 0, 0], [180, -0.2, 1], [1300, -0.2, 1], [1500, 0, 0]], brows: [[0, 0, 0], [250, 0.5, 0], [1300, 0.5, 0], [1600, 0, 0]], body: [[0, 0, 0, 0], [350, 0, 0.012, 0], [1300, 0, 0.012, 0], [1700, 0, 0, 0]] },
  glanceSide: { ms: 1400, look: [[0, 0, 0], [120, 1, 0], [600, 1, 0], [760, -1, 0], [1150, -1, 0], [1300, 0, 0]] },
  browPerk: { ms: 800, brows: [[0, 0, 0], [140, 1, 0], [500, 1, 0], [800, 0, 0]] },
  // A breath out: he sinks a little and comes back.
  sigh: { ms: 1500, eyes: [[300, 900, 'half']], body: [[0, 0, 0, 0], [350, 0, -0.025, 0], [850, 0, 0.04, 0], [1500, 0, 0, 0]] },

  // Tapped: he looks at the finger first, then answers. Each tap in a row is another one.
  tapHop: { ms: 900, look: [[0, 0, 0], [90, 1, 0], [200, 1, 0], [300, 0, 0]], eyes: [[210, 760, 'happy']], brows: [[0, 0, 0], [120, 1, 0], [700, 0.6, 0], [900, 0, 0]], body: [[0, 0, 0, 0], [180, 0, 0.09, 0], [330, 0.11, -0.07, 0], [500, 0, 0.11, 0], [640, 0, -0.035, 0], [780, 0, 0.015, 0], [900, 0, 0, 0]] },
  tapWave: { ms: 1100, frames: 'wave', look: [[0, 0, 0], [90, 1, 0], [250, 0, 0]], eyes: [[250, 800, 'happy']], body: [[0, 0, 0, 0], [130, 0, 0.04, 0], [320, 0.02, -0.03, 6], [520, 0.01, 0, -4], [720, 0.02, -0.02, 5], [1100, 0, 0, 0]] },
  tapLaugh: { ms: 1200, eyes: [[60, 1050, 'happy']], brows: [[0, 0, 0], [100, 0.8, 0], [1000, 0.8, 0], [1200, 0, 0]], body: [[0, 0, 0, 0], [110, 0, 0.07, -5], [220, 0.03, -0.03, 5], [330, 0, 0.06, -5], [440, 0.03, -0.03, 5], [550, 0, 0.06, -4], [660, 0.025, -0.02, 4], [800, 0, 0.05, -2], [1200, 0, 0, 0]] },

  // A workout done, a new best.
  cheer: { ms: 1500, big: true, frames: 'cheer', eyes: [[320, 1100, 'happy']], brows: [[0, 0, 0], [200, 1, 0], [1200, 1, 0], [1500, 0, 0]], body: [[0, 0, 0, 0], [160, 0, 0.1, 0], [330, 0.14, -0.08, -4], [520, 0, 0.12, 0], [700, 0.09, -0.05, 4], [870, 0, 0.09, 0], [1080, 0, -0.025, 0], [1500, 0, 0, 0]] },
  // The first time today: he was asleep, now you are both up.
  wake: { ms: 2400, frames: 'yawn', eyes: [[0, 500, 'closed'], [500, 720, 'half'], [860, 940, 'closed'], [1100, 1600, 'closed']], mouth: [[1100, 1600, 'o']], brows: [[0, -0.3, 0], [900, -0.3, 0], [1200, 1, 0], [1900, 0.5, 0], [2400, 0, 0]], body: [[0, 0, 0.05, 0], [700, 0, 0.05, 0], [1250, 0.015, -0.08, -3], [1600, 0.015, -0.08, 3], [1850, 0, 0.06, 0], [2100, 0, -0.02, 0], [2400, 0, 0, 0]] },
  // After a long time away. Glad, never a question about where you were.
  welcomeBack: { ms: 2500, frames: 'wave', eyes: [[0, 420, 'closed'], [1250, 2100, 'happy']], mouth: [[500, 800, 'o']], brows: [[0, -0.3, 0], [440, -0.3, 0], [560, 1, 0], [2100, 0.7, 0], [2500, 0, 0]], look: [[0, 0, 0], [700, -1, 0], [900, 1, 0], [1100, 0, 0]], body: [[0, 0, 0.06, 0], [430, 0, 0.06, 0], [570, 0.09, -0.08, 0], [780, 0, 0.09, 0], [980, 0, -0.03, 0], [1300, 0.02, -0.03, 7], [1550, 0.01, 0, -5], [1800, 0.02, -0.02, 6], [2500, 0, 0, 0]] },

  // Sign-in and lists: he looks from the thing he holds to the button that fills the page, then to you.
  pointDown: { ms: 2200, eyes: BLINK, look: [[0, 0, 0], [200, 0.3, 0.6], [700, 0.3, 0.6], [900, 0, 1], [1700, 0, 1], [1900, 0, 0]], brows: [[0, 0, 0], [900, 0, 0], [1100, 0.7, 0], [1900, 0.7, 0], [2200, 0, 0]] },
  // Retry: he pushes the two ends together.
  squeeze: { ms: 700, eyes: [[120, 520, 'closed']], brows: [[0, 0, 0], [120, -0.8, 1], [520, -0.8, 1], [700, 0, 0]], body: [[0, 0, 0, 0], [180, 0, 0.09, 0], [300, 0, 0.08, -2], [420, 0, 0.09, 2], [560, 0, -0.03, 0], [700, 0, 0, 0]] },
  // On the scale: a wobble, balance, a smile for you. It takes no number, so it is the same for every one.
  balance: { ms: 1500, look: [[0, 0, 1], [800, 0, 1], [1000, 0, 0]], eyes: [[1050, 1400, 'happy']], brows: [[0, 0, 0.5], [700, 0, 0.5], [1000, 0.6, 0], [1500, 0, 0]], body: [[0, 0, 0.05, 0], [160, 0, -0.02, 7], [360, 0, 0, -6], [540, 0, 0, 4], [700, 0, 0, -2], [850, 0, 0, 0], [1100, 0.03, -0.03, 0], [1300, 0, 0.03, 0], [1500, 0, 0, 0]] },
  // One happy chew.
  chew: { ms: 1100, eyes: [[150, 900, 'happy']], mouth: [[0, 150, 'o'], [280, 420, 'smile'], [560, 700, 'smile']], body: [[0, 0, 0, 0], [280, 0, 0.05, 0], [420, 0, -0.01, 0], [560, 0, 0.05, 0], [700, 0, -0.01, 0], [1100, 0, 0, 0]] },
  // A look up from under the blanket, near the end of a rest.
  peek: { ms: 1300, eyes: [[0, 180, 'half'], [180, 1050, 'open'], [1050, 1300, 'half']], look: [[0, 1, 0], [900, 1, 0], [1100, 0, 0]], brows: [[0, 0, 0], [200, 0.8, 0], [1000, 0.8, 0], [1300, 0, 0]] },
  // Up, wide eyed: the rest is over.
  rise: { ms: 700, brows: [[0, 0, 0], [120, 1, 0], [600, 0.6, 0], [700, 0, 0]], look: [[0, 1, 0.4], [700, 1, 0.4]], body: [[0, 0, 0.1, 0], [200, 0.1, -0.08, 0], [360, 0, 0.09, 0], [520, 0, -0.025, 0], [700, 0, 0, 0]] },
} as const satisfies Record<string, Move>

export type MoveName = keyof typeof MOVES

export interface Pose {
  eyes: EyeState | ''
  mouth: MouthState | ''
  x: number
  y: number
  brow: number
  tilt: number
  lift: number
  squash: number
  lean: number
}

export function sample(move: Move | null, t: number): Pose {
  'worklet'
  const pose: Pose = { eyes: '', mouth: '', x: 0, y: 0, brow: 0, tilt: 0, lift: 0, squash: 0, lean: 0 }
  if (!move || t < 0 || t >= move.ms) return pose
  const eyes = move.eyes
  if (eyes) for (let i = 0; i < eyes.length; i++) if (t >= eyes[i][0] && t < eyes[i][1]) pose.eyes = eyes[i][2]
  const mouth = move.mouth
  if (mouth) for (let i = 0; i < mouth.length; i++) if (t >= mouth[i][0] && t < mouth[i][1]) pose.mouth = mouth[i][2]
  // Between two keys he eases in and out.
  const at = (keys: readonly (readonly number[])[] | undefined, n: number): number => {
    'worklet'
    if (!keys || !keys.length) return 0
    if (t <= keys[0][0]) return keys[0][n]
    for (let i = 1; i < keys.length; i++) {
      if (t > keys[i][0]) continue
      const k = (t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])
      return keys[i - 1][n] + (keys[i][n] - keys[i - 1][n]) * k * k * (3 - 2 * k)
    }
    return keys[keys.length - 1][n]
  }
  pose.x = at(move.look, 1)
  pose.y = at(move.look, 2)
  pose.brow = at(move.brows, 1)
  pose.tilt = at(move.brows, 2)
  pose.lift = at(move.body, 1)
  pose.squash = at(move.body, 2)
  pose.lean = at(move.body, 3)
  return pose
}

/** Which drawn picture is up, -1 for the base. The pictures run from the start of the move. */
export function frameAt(ms: readonly number[], t: number): number {
  'worklet'
  if (t < 0) return -1
  let end = 0
  for (let i = 0; i < ms.length; i++) {
    end += ms[i]
    if (t < end) return i
  }
  return -1
}

/** The most a move leaves the ground by itself, shares of his picture. */
export const peakOf = (move: Move) => Math.max(0, ...(move.body ?? []).map((k) => k[1]))

/** How much of its own height a move gets where the place allows `air`. */
export function heightScale(move: Move, air: number): number {
  const peak = peakOf(move)
  if (!peak) return 1
  return move.big ? air / peak : Math.min(1, air / peak)
}

/** The landing after a jump goes on this long. */
export const LAND_MS = 320

/**
 * The big jump as one curve over the time he is off the ground: fast up, a long hang, faster down,
 * and a squash as he lands. `up` is 0 to 1 of the height; `squash` as in a move's body.
 */
export function jump(t: number, from: number, to: number): { up: number; squash: number } {
  'worklet'
  if (t < from || t >= to + LAND_MS) return { up: 0, squash: 0 }
  if (t >= to) {
    const d = t - to
    // Down into the ground fast, back out with a little too much.
    if (d < 70) return { up: 0, squash: 0.14 * (d / 70) }
    const k = (d - 70) / (LAND_MS - 70)
    return { up: 0, squash: 0.14 * (1 - k) * Math.cos(k * Math.PI * 1.5) }
  }
  const k = (t - from) / (to - from)
  if (k < 0.3) {
    const r = 1 - k / 0.3
    return { up: 1 - r * r * r, squash: -0.08 * r }
  }
  if (k < 0.76) return { up: 1, squash: 0 }
  const f = (k - 0.76) / 0.24
  return { up: 1 - f * f * f, squash: -0.07 * f }
}
