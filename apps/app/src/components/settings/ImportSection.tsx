import { ActivityIndicator, View } from 'react-native'
import { router } from 'expo-router'
import { dataImport, useAsyncAction, useTranslation } from '@lyftr/shared'
import { Alert, SettingsGroup, SettingsRow } from '../ui'
import { FileSpreadsheet } from '../ui/icons'
import { client, useServerInfo } from '../../lib/lyftr'
import { pickImportFile } from '../../lib/pickImportFile'
import { useImportDraft } from '../../stores/importDraft'
import { useTheme } from '../../theme/useTheme'

// The Import half of Settings > Import & export: one row that picks a file, asks the server what
// is in it, and opens the review page. A failure is said here, under the row, where the tap was.
// Hidden on a server that does not advertise it, so a newer app on an older server shows no dead row.
export function ImportSection() {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const supported = dataImport(useServerInfo())

  const start = useAsyncAction(async () => {
    const file = await pickImportFile()
    if (!file) return
    try {
      const preview = await client.importAPI.preview(file.part)
      useImportDraft.getState().set(file, preview)
    } catch (err) {
      file.dispose()
      throw err
    }
    router.push('/settings/import')
  }, t('settings.data.import.previewFailed'))

  if (!supported) return null

  return (
    <View className="gap-3">
      <SettingsGroup title={t('settings.data.import.section.title')} footnote={t('settings.data.import.section.footnote')}>
        <SettingsRow
          icon={FileSpreadsheet}
          label={t('settings.data.import.section.label')}
          description={t('settings.data.import.section.description')}
          right={start.busy ? <ActivityIndicator color={accent} accessibilityLabel={t('settings.data.import.busy')} /> : undefined}
          chevron={!start.busy}
          onPress={() => { if (!start.busy) void start.run() }}
        />
      </SettingsGroup>
      {start.error ? <Alert variant="error" size="compact">{start.error}</Alert> : null}
    </View>
  )
}
