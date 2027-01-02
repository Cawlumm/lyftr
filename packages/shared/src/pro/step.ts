// The next weight up, on the person's own plates and unit. Everything in here is in the person's
// unit; stored pounds go in and come out.

import { platesFor } from '../utils/plateLoad'
import { displayToLbs, lbsToDisplay } from '../utils/weight'
import type { Gear } from './types'

/** Absorbs what a kg to lb round trip leaves behind, in the person's unit. */
export const EPS = 0.02

const unitOf = (gear: Gear): 'lbs' | 'kg' => gear.weight_unit

/** The smallest change the gear allows, and the weight its steps are counted from. */
export function grid(equipment: string | undefined, gear: Gear): { inc: number; base: number } {
  const unit = unitOf(gear)
  const plates = platesFor(unit, gear)
  const sizes = plates.sizes.filter((s) => s > 0)
  if ((equipment === 'barbell' || equipment === 'e-z-curl-bar') && sizes.length) {
    return { inc: 2 * Math.min(...sizes), base: equipment === 'barbell' ? plates.bar : 0 }
  }
  return { inc: unit === 'kg' ? 2.5 : 5, base: 0 }
}

const tidy = (n: number) => Math.round(n * 1000) / 1000
/** A converted weight this close to a step counts as on it. */
const NEAR = 0.05

/** True when even the smallest step is more than a tenth of the weight (small dumbbells). */
export const bigStep = (lbs: number, equipment: string | undefined, gear: Gear): boolean =>
  grid(equipment, gear).inc > 0.1 * lbsToDisplay(lbs, unitOf(gear)) + EPS

/** The next weight up: at least 2%, the smallest the gear allows. More than 10% only when
 *  `bigStep`, and then one step of the gear. */
export function stepUp(lbs: number, equipment: string | undefined, gear: Gear): number {
  const unit = unitOf(gear)
  const cur = lbsToDisplay(lbs, unit)
  const { inc, base } = grid(equipment, gear)
  const wanted = cur + Math.max(1, Math.ceil((0.02 * cur) / inc - 1e-9)) * inc
  // Always on the gear's own steps, also from a weight logged in the other unit.
  let next = base + Math.floor((wanted - base + NEAR) / inc) * inc
  if (next <= cur + NEAR) next += inc
  return displayToLbs(tidy(next), unit)
}

/** One step of the gear down; null when there is nothing below. */
export function stepDown(lbs: number, equipment: string | undefined, gear: Gear): number | null {
  const unit = unitOf(gear)
  const cur = lbsToDisplay(lbs, unit)
  const { inc, base } = grid(equipment, gear)
  const next = base + Math.ceil((cur - base - EPS) / inc - 1) * inc
  return next > 0 && next >= base - EPS ? displayToLbs(tidy(next), unit) : null
}

/** `share` of the weight (0.9 for 10% less), on the nearest step and never above what it was. */
export function lighter(lbs: number, share: number, equipment: string | undefined, gear: Gear): number {
  if (!(lbs > 0) || share >= 1) return lbs
  const unit = unitOf(gear)
  const cur = lbsToDisplay(lbs, unit)
  const { inc, base } = grid(equipment, gear)
  let next = base + Math.round((cur * share - base) / inc) * inc
  // Less means less: a step down where rounding gave the old weight back, and no lower than the bar.
  if (next >= cur - EPS) next = base + Math.ceil((cur - base - EPS) / inc - 1) * inc
  if (next < base) next = base
  if (next >= cur - EPS || next <= 0) return lbs
  return displayToLbs(tidy(next), unit)
}

export const sameWeight = (a: number, b: number): boolean => Math.abs(a - b) <= 0.05

/** `n` of the sets, dropping the lightest first, so the top sets stay; in their own order. */
export function keepHeaviest<T extends { target_weight: number }>(sets: T[], n: number): T[] {
  if (n >= sets.length) return sets
  const keep = new Set([...sets].sort((a, b) => b.target_weight - a.target_weight).slice(0, n))
  return sets.filter((s) => keep.has(s))
}
