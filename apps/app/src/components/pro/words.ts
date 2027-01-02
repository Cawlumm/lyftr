import { formatDayInYear, type ProRecord, type ProStore, type Translate } from '@lyftr/shared'
import { storeHere } from '../../shop/shop'

/** What is said otherwise where Google takes the money: of this phone's store, or of the one that holds the subscription. */
type ByStore = 'nothing' | 'waiting' | 'againText' | 'deleteBilled' | 'deleteNeutral' | 'trial.then'
export const byStore = <K extends ByStore>(key: K, store: ProStore = storeHere()) => (store === 'google' ? `pro.google.${key}` as const : `pro.${key}` as const)

/** What the Settings row and the Pro page say of an account that has had Pro. */
export function proLine(t: Translate, record: ProRecord | null): string | null {
  if (record?.status === 'ended') return t('pro.ended')
  if (record?.status !== 'on') return null
  if (record.trial && record.until) return t('pro.trial.until', { date: formatDayInYear(record.until) })
  return record.plan === 'once' || !record.until ? t('pro.boughtOnce') : t('pro.until', { date: formatDayInYear(record.until) })
}

export const subscribed = (record: ProRecord | null): boolean => record?.status === 'on' && record.plan !== 'once'

/** What comes after the free days. */
export const trialThen = (t: Translate, record: ProRecord | null): string | null =>
  (record?.status === 'on' && record.trial ? t(`pro.trial.${record.trial}`) : null)

/** A subscription is still billed, also where Pro was since bought once. A trial that was cancelled never is. */
export const stillBilled = (record: ProRecord | null): boolean => (subscribed(record) && !(record?.status === 'on' && record.trial === 'cancelled')) || (record?.status === 'on' && !!record.renews)
