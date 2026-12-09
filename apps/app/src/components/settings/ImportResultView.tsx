import { View, useWindowDimensions } from 'react-native'
import { formatNumber, semanticInk, useTranslation, warningLine, type ImportResult } from '@lyftr/shared'
import { AppText, Card } from '../ui'
import { CheckCircle2 } from '../ui/icons'
import { useTheme } from '../../theme/useTheme'

// Roughly the share of the screen the centred block takes, so a short result is not stranded at
// the top of an empty page.
const BLOCK_SHARE = 0.55

function Count({ label, value }: { label: string; value: number }) {
  return (
    <View className="flex-row items-center justify-between py-2">
      <AppText variant="body" color="secondary" className="flex-1 pr-3">{label}</AppText>
      <AppText variant="numeric">{formatNumber(value, { grouped: true })}</AppText>
    </View>
  )
}

// What the import did: a success mark and the counts as rows, the page's content once it is done.
export function ImportResultView({ result }: { result: ImportResult }) {
  const { t } = useTranslation()
  const { isDark } = useTheme()
  const { height } = useWindowDimensions()
  const warnings = result.warnings ?? []
  return (
    <View className="justify-center gap-5" style={{ minHeight: Math.round(height * BLOCK_SHARE) }}>
      <View className="items-center gap-3">
        <CheckCircle2 size={44} color={semanticInk[isDark ? 'dark' : 'light'].success} />
        <AppText variant="heading" headingLevel={2} className="text-center">{t('settings.data.import.result.heading')}</AppText>
      </View>
      <Card className="px-4 py-1">
        <Count label={t('settings.data.import.result.rows.imported')} value={result.imported} />
        {result.created_exercises > 0 ? <Count label={t('settings.data.import.result.rows.created')} value={result.created_exercises} /> : null}
        {result.skipped_duplicates > 0 ? <Count label={t('settings.data.import.result.rows.skipped')} value={result.skipped_duplicates} /> : null}
      </Card>
      {warnings.length > 0 ? (
        <View className="gap-1.5">
          <AppText variant="subheading">{t('settings.data.import.notes.title')}</AppText>
          {warnings.map((w, i) => (
            <AppText key={`${w.code}-${w.detail ?? ''}-${i}`} variant="caption" color="muted">{warningLine(w, t)}</AppText>
          ))}
        </View>
      ) : null}
    </View>
  )
}
