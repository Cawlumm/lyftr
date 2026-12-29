import { displayWeight, formatNumber, todayStr, weekChange, weightShort, weightTrend, type WeightLog, type useTranslation } from '@lyftr/shared'

/** What the body weight did against a week ago, by the average of 7 days: one sentence, the same on
 *  Home and on Body weight. Null with nothing to compare, or no unit yet. */
export function weekLine(logs: readonly WeightLog[], unit: 'lbs' | 'kg' | '', t: ReturnType<typeof useTranslation>['t']): string | null {
  const change = unit ? weekChange(weightTrend(logs), todayStr()) : null
  if (change == null) return null
  const amount = displayWeight(Math.abs(change), unit)
  // The typed `t` over this many keys is past what TypeScript will instantiate.
  const say = t as unknown as (key: string, values: Record<string, unknown>) => string
  return say(amount < 0.3 ? 'weight.page.same' : change < 0 ? 'weight.page.less' : 'weight.page.more', { amount: formatNumber(amount), unit: weightShort(unit) })
}
