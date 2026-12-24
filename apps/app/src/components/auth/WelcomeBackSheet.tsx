import { useId } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { backupFiles } from '../../lib/backupFiles'
import { useTheme } from '../../theme/useTheme'
import { OptionObject } from '../onboarding/OptionObject'
import { ChevronRight } from '../ui/icons'
import { ListRow } from '../ui/ListRow'
import type { ObjectKey } from '../ui/objects'
import { Sheet, SheetHead } from '../ui/Sheet'
import { AppText } from '../ui/Typography'

interface Row {
  key: string
  object: ObjectKey
  title: string
  sub: string
  onPress: () => void
}

// The ways back in for someone who has used the app before.
export function WelcomeBackSheet({ open, onClose, onClosed, onFile, onServer, onSample }: {
  open: boolean
  onClose: () => void
  onClosed: () => void
  onFile: () => void
  onServer: () => void
  onSample: () => void
}) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const titleId = useId()
  const rows: Row[] = [
    ...(backupFiles ? [{ key: 'backup', object: 'gym-bag' as const, title: t('auth.back.backup'), sub: t('auth.back.backupSub'), onPress: onFile }] : []),
    { key: 'server', object: 'home', title: t('auth.back.server'), sub: t('auth.back.serverSub'), onPress: onServer },
    { key: 'sample', object: 'calendar-check', title: t('auth.back.sample'), sub: t('auth.back.sampleSub'), onPress: onSample },
  ]
  return (
    <Sheet open={open} onClose={onClose} onClosed={onClosed} haptic="selection" labelledBy={titleId}>
      <SheetHead title={t('auth.back.title')} titleId={titleId} onClose={onClose} />
      {/* Large text can take more than the sheet has. */}
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 22 }} showsVerticalScrollIndicator={false}>
        {rows.map((row, i) => (
          <View key={row.key} testID={row.key === 'backup' ? 'welcome-load-file' : undefined} collapsable={false}>
            <ListRow
              onPress={row.onPress}
              className={i === rows.length - 1 ? 'border-b-0' : ''}
              primary={(
                <View className="min-h-[52px] flex-row items-center gap-3">
                  <OptionObject objectKey={row.object} size={52} />
                  <View className="min-w-0 flex-1">
                    <AppText variant="bodySemibold">{row.title}</AppText>
                    <AppText variant="caption" color="secondary">{row.sub}</AppText>
                  </View>
                </View>
              )}
              right={<ChevronRight size={18} color={colors.txMuted} />}
            />
          </View>
        ))}
      </ScrollView>
    </Sheet>
  )
}
