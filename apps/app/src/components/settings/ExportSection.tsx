import { useRef, useState } from 'react'
import { ActivityIndicator, Platform, View } from 'react-native'
import { accountRestore, todayStr, useAsyncAction, useTranslation } from '@lyftr/shared'
import { Alert, Button, SettingsGroup, SettingsRow } from '../ui'
import { client, useServerInfo } from '../../lib/lyftr'
import { saveExport } from '../../lib/saveExport'
import { useTheme } from '../../theme/useTheme'

export type ExportFormat = 'json' | 'csv'

const JSON_EXPORT: ExportFormat = 'json'
const CSV_EXPORT: ExportFormat = 'csv'

const FORMATS: Record<ExportFormat, { mimeType: string }> = {
  json: { mimeType: 'application/json' },
  csv: { mimeType: 'text/csv' },
}

// The Export half of Settings > Import & export: two rows, each one fetch and one save. The
// server already wrote the file in the account's own units and days, so nothing is converted here.
export function ExportSection() {
  const { t } = useTranslation()
  const { accent } = useTheme()
  const back = accountRestore(useServerInfo())
  const [active, setActive] = useState<ExportFormat | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const last = useRef<ExportFormat>(JSON_EXPORT)
  const run = useAsyncAction(async (format: ExportFormat) => {
    last.current = format
    setActive(format)
    setSaved(null)
    try {
      const text = await client.exportAPI.download(format)
      const fileName = `lyftr-export-${todayStr()}.${format}`
      await saveExport(
        { text, fileName, mimeType: FORMATS[format].mimeType },
        { dialogTitle: t('settings.data.export.shareTitle') },
      )
      // A phone's share sheet is its own confirmation; a browser download just happens.
      if (Platform.OS === 'web') setSaved(fileName)
    } finally {
      setActive(null)
    }
  }, t('settings.data.export.failed'))

  const press = (format: ExportFormat) => () => { if (!run.busy) void run.run(format) }
  const spinner = (format: ExportFormat) =>
    active === format ? <ActivityIndicator color={accent} accessibilityLabel={t('settings.data.export.busy')} /> : undefined

  return (
    <View className="gap-3">
      <SettingsGroup footnote={t(back ? 'settings.data.export.footnoteBack' : 'settings.data.export.footnote')}>
        <SettingsRow
          label={t('settings.data.export.json.label')}
          description={t('settings.data.export.json.description')}
          right={spinner(JSON_EXPORT)}
          chevron={active !== JSON_EXPORT}
          onPress={press(JSON_EXPORT)}
        />
        <SettingsRow
          label={t('settings.data.export.csv.label')}
          description={t('settings.data.export.csv.description')}
          right={spinner(CSV_EXPORT)}
          chevron={active !== CSV_EXPORT}
          divider
          onPress={press(CSV_EXPORT)}
        />
      </SettingsGroup>
      {saved && !run.error ? (
        <Alert variant="success" size="compact">{t('settings.data.export.saved', { name: saved })}</Alert>
      ) : null}
      {run.error ? (
        <View className="gap-2">
          <Alert variant="error" size="compact">{run.error}</Alert>
          <Button variant="secondary" title={t('common.tryAgain')} onPress={press(last.current)} />
        </View>
      ) : null}
    </View>
  )
}
