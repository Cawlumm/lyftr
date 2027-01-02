import { router, type Href } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { SettingsGroup, SettingsRow } from '../ui'
import { shop, useAccess, useKnownPrices } from '../../shop'
import { useWarmPro } from '../../shop/warmPro'
import { proLine, stillBilled, subscribed, trialThen } from './words'

/** The one place in Settings that speaks of Pro. Nothing where there is no shop. */
export function ProSettingsGroup() {
  const { t } = useTranslation()
  const { shop: offered, record, waiting, closed } = useAccess()
  useWarmPro(offered && !closed)
  const prices = useKnownPrices()
  // A closed shop still brings back what was bought.
  if (!offered && !closed) return null
  return (
    <SettingsGroup title={t('pro.name')}>
      <SettingsRow
        label={(closed && !offered ? t('pro.restore') : proLine(t, record) ?? t('pro.cta'))}
        description={waiting ? t('pro.waiting') : trialThen(t, record, prices) ?? undefined}
        chevron
        href="/pro"
        onPress={() => router.push('/pro' as Href)}
      />
      {subscribed(record) || stillBilled(record) ? (
        <SettingsRow label={t('pro.manage')} divider chevron onPress={() => { shop?.manage().catch(() => {}) }} />
      ) : null}
    </SettingsGroup>
  )
}
