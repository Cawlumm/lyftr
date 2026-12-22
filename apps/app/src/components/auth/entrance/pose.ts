import { ENTRANCE } from './entranceData'
import type { Keys } from './types'

export interface Curve {
  t: number[]
  v: number[]
  /** The slope at each key. */
  m: number[]
}

/** A monotone cubic through the keys (Fritsch-Carlson), flat at the last one. */
export function curve(keys: Keys): Curve {
  const t = keys.map((k) => k[0])
  const v = keys.map((k) => k[1])
  const d = v.slice(1).map((next, i) => (next - v[i]) / (t[i + 1] - t[i]))
  const m = v.map((_, i) => (i === v.length - 1 ? 0 : i === 0 ? d[0] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2))
  d.forEach((slope, i) => {
    if (slope === 0) {
      m[i] = m[i + 1] = 0
      return
    }
    const long = Math.hypot(m[i] / slope, m[i + 1] / slope)
    if (long > 3) {
      m[i] *= 3 / long
      m[i + 1] *= 3 / long
    }
  })
  return { t, v, m }
}

export function valueAt(c: Curve, ms: number): number {
  'worklet'
  const last = c.t.length - 1
  if (ms <= c.t[0]) return c.v[0]
  if (ms >= c.t[last]) return c.v[last]
  let i = 0
  while (ms >= c.t[i + 1]) i++
  const h = c.t[i + 1] - c.t[i]
  const u = (ms - c.t[i]) / h
  const u2 = u * u
  const u3 = u2 * u
  return (2 * u3 - 3 * u2 + 1) * c.v[i] + (u3 - 2 * u2 + u) * h * c.m[i] + (-2 * u3 + 3 * u2) * c.v[i + 1] + (u3 - u2) * h * c.m[i + 1]
}

/** Straight lines between the keys; the ends hold. */
export function lineAt(keys: Keys, ms: number, column: number): number {
  'worklet'
  const last = keys.length - 1
  if (ms <= keys[0][0]) return keys[0][column]
  if (ms >= keys[last][0]) return keys[last][column]
  let i = 0
  while (ms >= keys[i + 1][0]) i++
  const u = (ms - keys[i][0]) / (keys[i + 1][0] - keys[i][0])
  return keys[i][column] + (keys[i + 1][column] - keys[i][column]) * u
}

export const PATH = {
  x: curve(ENTRANCE.path.x),
  up: curve(ENTRANCE.path.up),
  size: curve(ENTRANCE.path.size),
  turn: curve(ENTRANCE.path.turn),
  squash: curve(ENTRANCE.path.squash),
}

// How far under his feet's ground the ground is while he is small, a side per size lost.
export const DEPTH = 0.36

/** Where the middle of his picture is, from where it rests, and how large: shares of its side. */
export function offsetAt(ms: number) {
  const [gx, gy] = ENTRANCE.ground
  const k = valueAt(PATH.size, ms)
  return {
    x: (0.5 - gx) * (k - 1) + valueAt(PATH.x, ms),
    y: (0.5 - gy) * (k - 1) - valueAt(PATH.up, ms) - (1 - k) * DEPTH,
    k,
  }
}
