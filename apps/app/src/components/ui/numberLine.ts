import { REP_STEP, bodyweightStep, clampStep, fmtClock, formatNumber, maxWeight, sanitizeNumericInput, setStep, type PlateSet } from '@lyftr/shared'

// What each number a sheet changes may be: what one press of minus or plus adds, where it stops,
// and how it is typed. Steps come from number.ts, in the unit the person reads.

export type NumberKind = 'weight' | 'reps' | 'sets' | 'rest' | 'grams' | 'kcal' | 'bodyweight'

export interface NumberRule {
  step: number
  min: number
  max: number
  /** 'clock' is seconds, shown and typed as minutes:seconds. */
  mode: 'numeric' | 'decimal' | 'clock'
  /** Written with its decimal even when it is 0, as a scale does. */
  fixed?: boolean
}

export function numberRule(kind: NumberKind, opts: { unit?: string; equipment?: string; smallPlates?: boolean; /** The plates owned, which a bar's step follows. */ plates?: PlateSet; /** Body weight: the last weigh-ins in pounds, newest first. */ recent?: readonly number[] } = {}): NumberRule {
  const unit = opts.unit ?? ''
  switch (kind) {
    case 'weight': return { step: setStep('weight', opts), min: 0, max: maxWeight(unit), mode: 'decimal' }
    case 'bodyweight': return { step: bodyweightStep(unit, opts.recent), min: 0, max: maxWeight(unit), mode: 'decimal', fixed: true }
    case 'reps': return { step: REP_STEP, min: 0, max: 999, mode: 'numeric' }
    case 'sets': return { step: 1, min: 1, max: 99, mode: 'numeric' }
    case 'rest': return { step: 15, min: 0, max: 3600, mode: 'clock' }
    case 'grams': return { step: 10, min: 0, max: 100000, mode: 'decimal' }
    case 'kcal': return { step: 10, min: 0, max: 100000, mode: 'numeric' }
  }
}

export const stepValue = (value: string, direction: 1 | -1, rule: NumberRule): string =>
  String(clampStep(parseFloat(value) || 0, direction * rule.step, { min: rule.min, max: rule.max }))

/** The canonical value as a person reads it. A half-typed "182." keeps its separator. */
export function showValue(value: string, mode: NumberRule['mode'], fixed = false): string {
  const n = parseFloat(value)
  if (!Number.isFinite(n)) return '0'
  if (mode === 'clock') return fmtClock(n)
  const shown = formatNumber(n, { grouped: true, fixed: fixed && !value.endsWith('.') })
  return value.endsWith('.') ? shown + decimalMark() : shown
}

export const decimalMark = (): string => formatNumber(1.5).charAt(1)

const LONGEST = 6

/** The value after one of our own keys. `fresh` is the first key since the number was tapped: it
 *  replaces what was there, as typing over a selection does. */
export function typeKey(value: string, key: string, fresh: boolean, mode: NumberRule['mode']): string {
  if (mode === 'clock') {
    const seconds = fresh ? 0 : parseFloat(value) || 0
    const digits = String(Math.floor(seconds / 60) * 100 + (seconds % 60))
    const next = Number(key === 'del' ? (fresh ? '0' : digits.slice(0, -1)) : (seconds ? digits : '') + key)
    return next > 9999 ? value : String(Math.floor(next / 100) * 60 + (next % 100))
  }
  const base = fresh ? '' : value
  if (key === 'del') return base.slice(0, -1)
  const next = sanitizeNumericInput(base + key, mode)
  // Weights and grams are kept to one decimal place.
  if (next.length > LONGEST || /\.\d\d/.test(next)) return value
  return next.startsWith('.') ? `0${next}` : next.replace(/^0+(?=\d)/, '')
}
