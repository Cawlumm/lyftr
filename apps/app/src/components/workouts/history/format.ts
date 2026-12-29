import { displayVolume, displayWeight, formatNumber, i18n, weightShort, type ExerciseMetric } from '@lyftr/shared'

// Words and figures for the history block. Server values are lbs (or reps); `unit` is the user's
// weight_unit. Looked up when called, so callers render under useTranslation() to follow a language switch.

export const repsText = (n: number): string =>
  i18n.t('exercises.history.units.reps', { count: n, amount: formatNumber(n, { decimals: 0 }) })

export const weightText = (lbs: number, unit: string): string => `${formatNumber(displayWeight(lbs, unit))} ${weightShort(unit)}`.trim()

// A metric's value in the number the reader sees (unit applied, not yet written out).
export const metricNumber = (m: Pick<ExerciseMetric, 'kind'>, raw: number, unit: string): number =>
  m.kind === 'reps' ? raw : m.kind === 'volume' ? displayVolume(raw, unit) : displayWeight(raw, unit)

type Metric = Pick<ExerciseMetric, 'kind'> & Partial<Pick<ExerciseMetric, 'id'>>
// An estimate is not known to a tenth, so it does not claim one.
const metricDecimals = (m: Metric) => (m.kind === 'weight' && m.id !== 'est_1rm' ? 1 : 0)

/** A number the reader sees, written as finely as its metric is known. */
export const metricFigure = (m: Metric, shown: number): string => formatNumber(shown, { decimals: metricDecimals(m), grouped: true })

/** How far one value is from another, between the two as they are written. */
export const metricChange = (m: Metric, from: number, to: number, unit: string): number => {
  const k = 10 ** metricDecimals(m)
  const seen = (raw: number) => Math.round(metricNumber(m, raw, unit) * k)
  return (seen(to) - seen(from)) / k
}

export const metricText = (m: Metric, raw: number, unit: string): string =>
  m.kind === 'reps'
    ? repsText(raw)
    : `${metricFigure(m, metricNumber(m, raw, unit))} ${weightShort(unit)}`.trim()
