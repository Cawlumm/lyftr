import { REP_STEP, bodyweightStep, clampStep, formatDuration, formatNumber, maxWeight, sanitizeDurationInput, sanitizeNumericInput, setStep, type PlateSet } from '@lyftr/shared'

// What each number a sheet changes may be: what one press of minus or plus adds, where it stops,
// and how it is typed. Steps come from number.ts, in the unit the person reads.

export type NumberKind = 'weight' | 'reps' | 'sets' | 'rest' | 'distance' | 'grams' | 'servings' | 'kcal' | 'bodyweight'

export interface NumberRule {
  step: number
  min: number
  max: number
  /** 'clock' is seconds, shown as a clock and typed as digits that fill from the right (duration.ts). */
  mode: 'numeric' | 'decimal' | 'clock'
  /** Written with its decimal even when it is 0, as a scale does. */
  fixed?: boolean
  /** How many places a decimal keeps; one unless said. */
  decimals?: number
  /** What the empty bar weighs, below which there is nothing to step to. */
  bar?: number
}

export function numberRule(kind: NumberKind, opts: { unit?: string; equipment?: string; smallPlates?: boolean; /** The plates owned, which a bar's step follows. */ plates?: PlateSet; /** Body weight: the last weigh-ins in pounds, newest first. */ recent?: readonly number[] } = {}): NumberRule {
  const unit = opts.unit ?? ''
  switch (kind) {
    case 'weight': return {
      step: setStep('weight', opts), min: 0, max: maxWeight(unit), mode: 'decimal',
      // A curl bar weighs less than the one in the settings, and how much is not known.
      ...(opts.plates && opts.equipment === 'barbell' && { bar: opts.plates.bar }),
    }
    case 'bodyweight': return { step: bodyweightStep(unit, opts.recent), min: 0, max: maxWeight(unit), mode: 'decimal', fixed: true }
    case 'reps': return { step: REP_STEP, min: 0, max: 999, mode: 'numeric' }
    case 'sets': return { step: 1, min: 1, max: 99, mode: 'numeric' }
    case 'rest': return { step: 15, min: 0, max: 3600, mode: 'clock' }
    case 'distance': return { step: 0.1, min: 0, max: unit === 'kg' ? 1000 : 620, mode: 'decimal', decimals: 2 }
    case 'servings': return { step: 0.5, min: 0, max: 100000, mode: 'decimal', decimals: 2 }
    case 'grams': return { step: 10, min: 0, max: 100000, mode: 'decimal' }
    case 'kcal': return { step: 10, min: 0, max: 100000, mode: 'numeric' }
  }
}

export const stepValue = (value: string, direction: 1 | -1, rule: NumberRule): string =>
  String(clampStep(parseFloat(value) || 0, direction * rule.step, { min: rule.min, max: rule.max, decimals: rule.decimals, bar: rule.bar }))

/** The canonical value as a person reads it. A half-typed "182." keeps its separator. */
export function showValue(value: string, mode: NumberRule['mode'], fixed = false, decimals = 1): string {
  const n = parseFloat(value)
  if (!Number.isFinite(n)) return '0'
  if (mode === 'clock') return formatDuration(n)
  const shown = formatNumber(n, { decimals, grouped: true, fixed: fixed && !value.endsWith('.') })
  return value.endsWith('.') ? shown + decimalMark() : shown
}

export const decimalMark = (): string => formatNumber(1.5).charAt(1)

/** A field's text as the person reads it. The buffer and the planned number keep ".", and words that
 *  stand in a field's place are left as they are. */
export const inMark = (text: string): string => text.replace(/^(\+?\d*)\./, (_, whole: string) => whole + decimalMark())

const LONGEST = 6

/** The text after one of our own keys. `fresh` is the first key since the number was tapped: it
 *  replaces what was there, as typing over a selection does. For a clock the text is the digits typed,
 *  never the seconds they make: turned back into digits after each key, 905 would carry to 13:05. */
export function typeKey(value: string, key: string, fresh: boolean, mode: NumberRule['mode'], decimals = 1): string {
  const base = fresh ? '' : value
  if (mode === 'clock') {
    if (key === 'del') return base.slice(0, -1)
    const digits = (base + key).replace(/^0+/, '')
    // Six digits are h mm ss; a seventh is not taken.
    return sanitizeDurationInput(digits) === digits ? digits : value
  }
  if (key === 'del') return base.slice(0, -1)
  // Weights and grams are kept to one decimal place, a distance and servings to two.
  const next = sanitizeNumericInput(base + key, mode, decimals)
  if (next.length > LONGEST) return value
  return next.startsWith('.') ? `0${next}` : next.replace(/^0+(?=\d)/, '')
}
