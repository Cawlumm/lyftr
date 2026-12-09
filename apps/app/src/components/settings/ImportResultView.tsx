import { View } from 'react-native'
import { useTranslation, warningLine, type ImportResult } from '@lyftr/shared'
import { AppText, Card } from '../ui'
import { useImportT } from './useImportT'

// What the import did, in counts: the page's content once it has finished.
export function ImportResultView({ result }: { result: ImportResult }) {
  const { t } = useTranslation()
  const loose = useImportT()
  const warnings = result.warnings ?? []
  return (
    <View className="gap-4">
      <Card className="gap-1.5">
        <AppText variant="heading" headingLevel={2}>{t('settings.data.import.result.imported', { count: result.imported })}</AppText>
        {result.skipped_duplicates > 0 ? (
          <AppText variant="body" color="secondary">{t('settings.data.import.result.skipped', { count: result.skipped_duplicates })}</AppText>
        ) : null}
        {result.created_exercises > 0 ? (
          <AppText variant="body" color="secondary">{t('settings.data.import.result.created', { count: result.created_exercises })}</AppText>
        ) : null}
      </Card>
      {warnings.length > 0 ? (
        <View className="gap-1.5">
          <AppText variant="subheading">{t('settings.data.import.notes.title')}</AppText>
          {warnings.map((w, i) => (
            <AppText key={`${w.code}-${w.detail ?? ''}-${i}`} variant="caption" color="muted">{warningLine(w, loose)}</AppText>
          ))}
        </View>
      ) : null}
    </View>
  )
}
