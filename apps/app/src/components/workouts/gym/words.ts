import type { TFunction } from 'i18next'
import { displayWeight, formatNumber, formatSet, type SetValues } from '@lyftr/shared'

/** A number as the plate writes it beside another: the person's own decimal mark. */
export const plateNumberText = (n: number) => formatNumber(n, { decimals: 1 })

/** Weight (lbs) by reps as the plate has them, without units; for anything else the words. */
export function shortWords(v: SetValues, unit: string, t: TFunction, distanceUnit?: string): string {
  return v.weight && v.reps && unit ? `${plateNumberText(displayWeight(v.weight, unit))} × ${v.reps}` : formatSet(v, { unit, distanceUnit, t })
}
