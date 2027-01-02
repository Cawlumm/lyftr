import { formatDayInYear, type ProRecord, type Translate } from '@lyftr/shared'
import type { Product } from '../../shop'

/** What the Settings row and the Pro page say of an account that has had Pro. */
export function proLine(t: Translate, record: ProRecord | null): string | null {
  if (record?.status === 'ended') return t('pro.ended')
  if (record?.status !== 'on') return null
  if (record.trial && record.until) return t('pro.trial.until', { date: formatDayInYear(record.until) })
  if (record.plan === 'once' || !record.until) return t('pro.boughtOnce')
  const says = record.renews === undefined ? 'pro.until' : record.renews ? 'pro.renewsOn' : 'pro.endsOn'
  return t(says, { date: formatDayInYear(record.until) })
}

export const subscribed = (record: ProRecord | null): boolean => record?.status === 'on' && record.plan !== 'once'

/** What comes after the free days: what it costs, where the store has said its prices. */
export function trialThen(t: Translate, record: ProRecord | null, products: Product[] | null): string | null {
  if (record?.status !== 'on' || !record.trial) return null
  const price = record.trial === 'runs' && record.plan === 'yearly' && products?.find((p) => p.id === 'pro_yearly')?.price
  return price ? t('pro.trial.costs', { price: t('pro.yearly', { price }) }) : t(`pro.trial.${record.trial}`)
}

/** Bought once, and a subscription beside it will be billed again. */
export const billedBeside = (record: ProRecord | null): boolean => record?.status === 'on' && record.plan === 'once' && !!record.renews

/** A subscription is still billed, also where Pro was since bought once. One that was cancelled never is. */
export const stillBilled = (record: ProRecord | null): boolean =>
  billedBeside(record) || (record?.status === 'on' && record.plan !== 'once' && record.trial !== 'cancelled' && record.renews !== false)
