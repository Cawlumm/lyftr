import { sanitizeNumericInput, formatNumber } from './number'

// Distance is stored in meters, and the display unit follows the weight unit: kg -> km,
// anything else (lbs) -> mi. There is no separate distance setting.
const METERS_PER_MILE = 1609.344
const METERS_PER_KM = 1000

// The server's bound on a set's distance and a program's target (lte=1000000).
export const MAX_DISTANCE_METERS = 1000000

export type DistanceUnit = 'km' | 'mi' | ''

export const distanceUnitLabel = (weightUnit: string): DistanceUnit => (weightUnit === 'kg' ? 'km' : weightUnit === '' ? '' : 'mi')

const metersPerUnit = (weightUnit: string): number => (distanceUnitLabel(weightUnit) === 'km' ? METERS_PER_KM : distanceUnitLabel(weightUnit) === '' ? NaN : METERS_PER_MILE)

export const metersToDisplay = (meters: number, weightUnit: string): number => meters / metersPerUnit(weightUnit)

export const displayToMeters = (value: number, weightUnit: string): number => value * metersPerUnit(weightUnit)

// Meters as a reader sees them: at most two decimals, in the app language's notation.
export const formatDistance = (meters: number, weightUnit: string): string =>
  `${formatNumber(metersToDisplay(meters, weightUnit), { decimals: 2 })} ${distanceUnitLabel(weightUnit)}`.trim()

// Typed text in the display unit -> meters; empty or unreadable is 0, and it stops at the server's bound.
export function parseDistanceInput(raw: string, weightUnit: string): number {
  const n = Number(sanitizeNumericInput(raw, 'decimal'))
  return Number.isFinite(n) ? Math.min(MAX_DISTANCE_METERS, displayToMeters(n, weightUnit)) : 0
}
