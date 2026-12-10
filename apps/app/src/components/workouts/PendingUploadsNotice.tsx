import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { AppText, Card, interactive } from '../ui'
import { ChevronRight, Smartphone } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'
import { usePendingUploads } from '../../lib/pendingUploads'

// "1 workout waiting to upload" on Home, linking to the cards on the Workouts list.
export function PendingUploadsNotice() {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const count = usePendingUploads().length
  if (!count) return null
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.navigate('/workouts')}
      className={`active:opacity-80 ${interactive('hover:opacity-90')}`}
    >
      <Card className="flex-row items-center gap-3 rounded-2xl">
        <View className="h-10 w-10 items-center justify-center rounded-xl border border-surface-border bg-surface-muted">
          <Smartphone size={20} color={colors.txMuted} />
        </View>
        <View className="min-w-0 flex-1">
          <AppText variant="bodySemibold">{t('outbox.notice', { count })}</AppText>
          <AppText variant="caption" color="muted">{t('outbox.noticeHint')}</AppText>
        </View>
        <ChevronRight size={16} color={colors.txMuted} />
      </Card>
    </Pressable>
  )
}
