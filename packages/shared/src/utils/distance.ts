import { sanitizeNumericInput, formatNumber } from './number'

// Distance is stored in meters, and the display unit follows the weight unit: kg -> km,
// anything else (lbs) -> mi. There is no separate distance setting.
const METERS_PER_MILE = 1609.344
const METERS_PER_KM = 1000

export type DistanceUnit = 'km' | 'mi'

export const distanceUnitLabel = (weightUnit: string): DistanceUnit => (weightUnit === 'kg' ? 'km' : 'mi')

const metersPerUnit = (weightUnit: string): number => (distanceUnitLabel(weightUnit) === 'km' ? METERS_PER_KM : METERS_PER_MILE)

export const metersToDisplay = (meters: number, weightUnit: string): number => meters / metersPerUnit(weightUnit)

export const displayToMeters = (value: number, weightUnit: string): number => value * metersPerUnit(weightUnit)

// Meters as a reader sees them: at most two decimals, in the app language's notation.
export const formatDistance = (meters: number, weightUnit: string): string =>
  `${formatNumber(metersToDisplay(meters, weightUnit), { decimals: 2 })} ${distanceUnitLabel(weightUnit)}`

// Typed text in the display unit -> meters; empty or unreadable is 0.
export function parseDistanceInput(raw: string, weightUnit: string): number {
  const n = Number(sanitizeNumericInput(raw, 'decimal'))
  return Number.isFinite(n) ? displayToMeters(n, weightUnit) : 0
}
