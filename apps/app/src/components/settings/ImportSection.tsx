import { Image, View } from 'react-native'
import { router } from 'expo-router'
import { dataImport, useAsyncAction, useTranslation } from '@lyftr/shared'
import { Alert, Button, SettingsRow } from '../ui'
import { OBJECT_IMAGES } from '../ui/objects/images'
import { client, useServerInfo } from '../../lib/lyftr'
import { pickImportFile } from '../../lib/pickImportFile'
import { useImportDraft } from '../../stores/importDraft'

// Bringing workouts in, before there is a file: what will happen, and one button that picks it,
// asks the server what is in it and opens the review page. A failure is said here, by the button.
// Nothing on a server that does not advertise it.
export function ImportSection() {
  const { t } = useTranslation()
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
    <View className="gap-4">
      <Image source={OBJECT_IMAGES['gym-bag']} accessible={false} alt="" resizeMode="contain" style={{ width: 170, height: 170, alignSelf: 'center' }} />
      <View>
        <SettingsRow label={t('settings.data.import.bring.skipped')} description={t('settings.data.import.bring.skippedHint')} />
        <SettingsRow label={t('settings.data.import.bring.seeFirst')} description={t('settings.data.import.bring.seeFirstHint')} divider />
      </View>
      {start.error ? <Alert variant="error" size="compact">{start.error}</Alert> : null}
      <Button
        size="pill"
        title={t('settings.data.import.bring.choose')}
        onPress={() => { void start.run() }}
        loading={start.busy}
        loadingTitle={t('settings.data.import.busy')}
      />
    </View>
  )
}
