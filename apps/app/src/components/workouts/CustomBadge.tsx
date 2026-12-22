import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { AppText } from '../ui'
import { useTheme } from '../../theme/useTheme'

// `pill` is MuscleBadge's: the exercise page sets the badge among its pill tags.
export function CustomBadge({ className = '', pill = false }: { className?: string; pill?: boolean }) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  return (
    <View
      accessible
      accessibilityLabel={t('exercises.custom.badgeLabel')}
      className={`rounded-full bg-brand-500/15 ${pill ? 'px-3 py-1' : 'self-start px-2 py-0.5'} ${className}`}
    >
      <AppText variant="caption" className="font-sans-semibold text-[13px]" style={{ color: accent }}>{t('exercises.custom.badge')}</AppText>
    </View>
  )
}
