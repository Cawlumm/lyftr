import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useAppleLeft } from '../../lib/leavePhone'
import { Sheet, SheetHead } from '../ui/Sheet'
import { SheetButton } from '../ui/SheetButton'
import { AppText } from '../ui/Typography'

/** Our side is deleted and erased by now; Apple's list only its owner can change. */
export function AppleLeftSheet() {
  const { t } = useTranslation()
  const left = useAppleLeft((s) => s.left)
  const close = () => useAppleLeft.setState({ left: false })
  return (
    <Sheet open={left} onClose={close} labelledBy="apple-left" width="sm">
      <SheetHead title={t('account.appleLeft.title')} titleId="apple-left" />
      <View className="gap-5 px-[22px]">
        <AppText variant="body" color="secondary">{t('account.appleLeft.text')}</AppText>
        <SheetButton variant="primary" label={t('common.done')} onPress={close} />
      </View>
    </Sheet>
  )
}
