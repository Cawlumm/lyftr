import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { todayStr, useAsyncAction, useTranslation } from '@lyftr/shared'
import { Alert, SettingsGroup, SettingsRow } from '../ui'
import { FileJson, FileSpreadsheet } from '../ui/icons'
import { client } from '../../lib/lyftr'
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
  const [active, setActive] = useState<ExportFormat | null>(null)

  const run = useAsyncAction(async (format: ExportFormat) => {
    setActive(format)
    try {
      const text = await client.exportAPI.download(format)
      await saveExport(
        { text, fileName: `lyftr-export-${todayStr()}.${format}`, mimeType: FORMATS[format].mimeType },
        { dialogTitle: t('settings.data.export.shareTitle') },
      )
    } finally {
      setActive(null)
    }
  }, t('settings.data.export.failed'))

  const press = (format: ExportFormat) => () => { if (!run.busy) void run.run(format) }
  const spinner = (format: ExportFormat) =>
    active === format ? <ActivityIndicator color={accent} accessibilityLabel={t('settings.data.export.busy')} /> : undefined

  return (
    <View className="gap-3">
      <SettingsGroup title={t('settings.data.export.title')} footnote={t('settings.data.export.footnote')}>
        <SettingsRow
          icon={FileJson}
          label={t('settings.data.export.json.label')}
          description={t('settings.data.export.json.description')}
          right={spinner(JSON_EXPORT)}
          chevron={active !== JSON_EXPORT}
          onPress={press(JSON_EXPORT)}
        />
        <SettingsRow
          icon={FileSpreadsheet}
          label={t('settings.data.export.csv.label')}
          description={t('settings.data.export.csv.description')}
          right={spinner(CSV_EXPORT)}
          chevron={active !== CSV_EXPORT}
          divider
          onPress={press(CSV_EXPORT)}
        />
      </SettingsGroup>
      {run.error ? <Alert variant="error" size="compact">{run.error}</Alert> : null}
    </View>
  )
}
