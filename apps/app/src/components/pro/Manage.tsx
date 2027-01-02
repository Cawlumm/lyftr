import { View } from 'react-native'
import { useTranslation, type ProRecord } from '@lyftr/shared'
import { storeElsewhere } from '../../shop/shop'
import { AppText, Button } from '../ui'

/** The way to the store's page for a subscription. One that the other phone's store holds is ended there. */
export function ManageSubscription({ record, onManage }: { record: ProRecord | null; onManage: () => void }) {
  const { t } = useTranslation()
  const other = storeElsewhere(record)
  return (
    <View className="gap-2">
      {other ? <AppText variant="body" color="secondary" className="text-center">{t(`pro.there.${other}`)}</AppText> : null}
      {/* Google's page is the same in any browser. Apple's is for its own phones. */}
      {other === 'apple' ? null : <Button title={t('pro.manage')} variant="secondary" onPress={onManage} />}
    </View>
  )
}
