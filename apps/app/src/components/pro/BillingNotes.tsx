// What the ways out of an account have to say about money (components/account).
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { openPurchasesHere, shop, useAccess, useOwnServer } from '../../shop'
import { storeElsewhere } from '../../shop/shop'
import { ManageSubscription } from './Manage'
import { byStore, stillBilled } from './words'

/** Deleting an account ends nothing at the store. Nothing for who the store says is not billed. */
export function StillBilled() {
  const { t } = useTranslation()
  const { record } = useAccess()
  const own = useOwnServer()
  const [silent, setSilent] = useState(false)
  // An account of somebody's own server has bought nothing.
  if (own) return null
  // No shop, or no answer of it: they may have subscribed all the same.
  if (!shop || !record) return <AppText variant="body" color="secondary" className="mb-3">{t(byStore('deleteNeutral'))}</AppText>
  if (!stillBilled(record)) return null
  const manage = () => { setSilent(false); shop?.manage().catch(() => setSilent(true)) }
  return (
    <View className="mb-3 gap-1">
      <AppText variant="bodySemibold">{t(byStore('deleteBilled', storeElsewhere(record) ?? undefined))}</AppText>
      {silent ? <AppText variant="caption" accessibilityRole="alert">{t('pro.noPrices')}</AppText> : null}
      <ManageSubscription record={record} onManage={manage} />
    </View>
  )
}

/** Leaving an account with a purchase still open: said while the sheet is up. */
export function PurchaseStillOpen({ asked }: { asked: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!asked) return
    openPurchasesHere().then((notes) => setOpen(notes.length > 0), () => {})
  }, [asked])
  return open ? <AppText variant="bodySemibold" className="mb-1">{t('pro.signOutOpen')}</AppText> : null
}
