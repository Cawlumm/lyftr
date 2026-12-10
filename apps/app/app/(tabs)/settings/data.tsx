import { ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { useTranslation } from '@lyftr/shared'
import { AppText, IconButton, Screen, scrollBleed } from '../../../src/components/ui'
import { ArrowLeft } from '../../../src/components/ui/icons'
import { ExportSection } from '../../../src/components/settings/ExportSection'
import { ImportSection } from '../../../src/components/settings/ImportSection'
import { useSessionPillInset } from '../../../src/components/workouts/SessionPill'

// A list of actions, not a form: nothing here is edited and then saved, so it is a Screen of
// SettingsGroups (as Settings itself is) rather than a FormPage, whose footer exists for a
// primary action and a discard guard this page has neither of. Picking a file for Import opens
// settings/import, which is a form.
export default function DataScreen() {
  const { t } = useTranslation()
  const pillInset = useSessionPillInset()
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'))

  return (
    <Screen maxWidth="medium">
      <ScrollView style={scrollBleed} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: pillInset }}>
        <View className="gap-6 py-4">
          <View className="flex-row items-center gap-3">
            <IconButton icon={ArrowLeft} label={t('common.goBack')} variant="ghost" size="md" onPress={back} />
            <View className="flex-1">
              <AppText variant="title" headingLevel={1}>{t('settings.data.title')}</AppText>
              <AppText variant="caption" color="muted" className="mt-0.5">{t('settings.data.subtitle')}</AppText>
            </View>
          </View>
          <ExportSection />
          <ImportSection />
        </View>
      </ScrollView>
    </Screen>
  )
}
