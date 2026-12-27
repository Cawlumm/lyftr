import type { PlateSet, UserSettings } from '../types'

// The plates that are on a bar for a weight: the one place that works it out, for every screen that
// draws a loaded bar. Weights here are in the person's own unit, because plates are: a 20 kg plate
// is not 44.09 lb on any bar. Convert the stored pounds with lbsToDisplay before asking, and do not
// round them first (round1 turns 61.25 kg into a weight no bar can make).

export interface PlateLoad {
  bar: number
  /** One side, from the middle of the bar outwards: heaviest first. Both sides are the same. */
  side: number[]
  /** What the drawn bar weighs. */
  total: number
  /** False when these plates cannot make the weight asked for; `total` is then the nearest below it,
   *  or the bar alone. The number written beside the bar stays the weight really lifted. */
  exact: boolean
}

const DEFAULTS: Record<'lbs' | 'kg', PlateSet> = {
  lbs: { bar: 45, sizes: [45, 35, 25, 10, 5, 2.5] },
  kg: { bar: 20, sizes: [25, 20, 15, 10, 5, 2.5, 1.25] },
}

export const platesFor = (unit: 'lbs' | 'kg', settings?: Partial<Pick<UserSettings, 'plates_lbs' | 'plates_kg'>> | null): PlateSet =>
  (unit === 'kg' ? settings?.plates_kg : settings?.plates_lbs) ?? DEFAULTS[unit]

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
// A converted weight is off by less than this.
const SLACK = 0.02

export function plateLoad(weight: number, plates: PlateSet): PlateLoad {
  const bar = plates.bar > 0 ? plates.bar : 0
  const none = (): PlateLoad => ({ bar, side: [], total: bar, exact: Math.abs(weight - bar) <= SLACK })
  const sizes = [...new Set(plates.sizes.filter((s) => s > 0).map((s) => Math.round(s * 100)))].sort((a, b) => b - a)
  const room = Math.floor(((weight - bar) / 2 + SLACK / 2) * 100)
  if (!sizes.length || !(room > 0)) return none()
  const step = sizes.reduce(gcd)
  // The most that can be made, with the fewest plates; greedy is wrong for a set like 20 and 15.
  // No real bar holds a tonne a side, which keeps the table small whatever was typed.
  const top = Math.floor(Math.min(room, 100_000) / step)
  const units = sizes.map((s) => s / step)
  const count = new Array<number>(top + 1).fill(Infinity)
  const last = new Array<number>(top + 1).fill(0)
  count[0] = 0
  for (let i = 1; i <= top; i++) {
    for (const u of units) {
      if (u <= i && count[i - u] + 1 < count[i]) {
        count[i] = count[i - u] + 1
        last[i] = u
      }
    }
  }
  let made = top
  while (made > 0 && count[made] === Infinity) made--
  const side: number[] = []
  for (let i = made; i > 0; i -= last[i]) side.push((last[i] * step) / 100)
  side.sort((a, b) => b - a)
  const total = bar + 2 * ((made * step) / 100)
  return { bar, side, total, exact: Math.abs(weight - total) <= SLACK }
}

/** The plate pictures there are, named by the pound plate each was drawn as. */
export const PLATE_ARTS = [45, 35, 25, 10, 5, 2.5, 1.25] as const
export type PlateArt = (typeof PLATE_ARTS)[number]

// A kilo plate takes the colour and size of the pound plate that stands where it does.
const KG_ART: ReadonlyArray<[number, PlateArt]> = [[20, 45], [15, 35], [10, 25], [5, 10], [2.5, 5], [1.25, 2.5], [0, 1.25]]

export const plateArt = (size: number, unit: 'lbs' | 'kg'): PlateArt => {
  if (unit === 'kg') return KG_ART.find(([kg]) => size >= kg)![1]
  return PLATE_ARTS.find((a) => size >= a) ?? 1.25
}
