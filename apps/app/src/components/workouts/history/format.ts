import { displayVolume, displayWeight, formatNumber, i18n, weightShort, type ExerciseMetric } from '@lyftr/shared'

// Words and figures for the history block. Server values are lbs (or reps); `unit` is the user's
// weight_unit. Looked up when called, so callers render under useTranslation() to follow a language switch.

export const repsText = (n: number): string =>
  i18n.t('exercises.history.units.reps', { count: n, amount: formatNumber(n, { decimals: 0 }) })

export const weightText = (lbs: number, unit: string): string => `${formatNumber(displayWeight(lbs, unit))} ${weightShort(unit)}`.trim()

// A metric's value in the number the reader sees (unit applied, not yet written out).
export const metricNumber = (m: Pick<ExerciseMetric, 'kind'>, raw: number, unit: string): number =>
  m.kind === 'reps' ? raw : m.kind === 'volume' ? displayVolume(raw, unit) : displayWeight(raw, unit)

export const metricText = (m: Pick<ExerciseMetric, 'kind'>, raw: number, unit: string): string =>
  m.kind === 'reps'
    ? repsText(raw)
    : `${formatNumber(metricNumber(m, raw, unit), { decimals: m.kind === 'volume' ? 0 : 1, grouped: true })} ${weightShort(unit)}`.trim()

export const signOf = (n: number): string => (n < 0 ? '−' : '+')

// A signed change: "+16 lb", "−3 reps".
export const deltaText = (m: Pick<ExerciseMetric, 'kind'>, rawDelta: number, unit: string): string =>
  m.kind === 'reps'
    ? i18n.t('exercises.history.trendReps', { count: Math.abs(rawDelta), sign: signOf(rawDelta), amount: formatNumber(Math.abs(rawDelta), { decimals: 0 }) })
    : `${signOf(rawDelta)}${metricText(m, Math.abs(rawDelta), unit)}`
