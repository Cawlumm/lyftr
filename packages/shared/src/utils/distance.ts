import { sanitizeNumericInput, formatNumber } from './number'

// Distance is stored in meters. Display and entry use km or mi from the user's
// distance_unit setting. A missing setting, or a weight unit passed by an older
// caller, still uses today's pairing: kg -> km, anything else -> mi.
const METERS_PER_MILE = 1609.344
const METERS_PER_KM = 1000

// The server's bound on a set's distance and a program's target (lte=1000000).
export const MAX_DISTANCE_METERS = 1000000

export type DistanceUnit = 'km' | 'mi'

// km/mi pass through. kg -> km; anything else (lbs, lb, missing) -> mi.
export const distanceUnitOf = (unit?: string | null): DistanceUnit =>
  unit === 'km' || unit === 'kg' ? 'km' : 'mi'

export const defaultDistanceUnit = (weightUnit: string): DistanceUnit => (weightUnit === 'kg' ? 'km' : 'mi')

export const distanceUnitLabel = (unit: string): DistanceUnit => distanceUnitOf(unit)

const metersPerUnit = (unit: string): number => (distanceUnitOf(unit) === 'km' ? METERS_PER_KM : METERS_PER_MILE)

export const metersToDisplay = (meters: number, unit: string): number => meters / metersPerUnit(unit)

export const displayToMeters = (value: number, unit: string): number => value * metersPerUnit(unit)

// Meters as a reader sees them: at most two decimals, in the app language's notation.
export const formatDistance = (meters: number, unit: string): string =>
  `${formatNumber(metersToDisplay(meters, unit), { decimals: 2 })} ${distanceUnitLabel(unit)}`

// Typed text in the display unit -> meters; empty or unreadable is 0, and it stops at the server's bound.
export function parseDistanceInput(raw: string, unit: string): number {
  const n = Number(sanitizeNumericInput(raw, 'decimal'))
  return Number.isFinite(n) ? Math.min(MAX_DISTANCE_METERS, displayToMeters(n, unit)) : 0
}
