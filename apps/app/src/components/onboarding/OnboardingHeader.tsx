import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { ChevronLeft } from '../ui/icons'

export interface HeaderProps {
  /** 1-based position of this step, and how many there are. */
  step: number
  total: number
  /** Back goes one step; omit it where there is nothing before (the first step shows no chevron). */
  onBack?: () => void
  /** Skip leaves the question unanswered and moves on. */
  onSkip?: () => void
  skipDisabled?: boolean
}

// The top of every step: Back, the segmented progress, Skip. Its own words are the only copy here.
export function OnboardingHeader({ step, total, onBack, onSkip, skipDisabled }: HeaderProps) {
  const { t } = useTranslation()
  const { isDark, colors, brand } = useTheme()
  // The pick's colour, the same token a chosen ChoiceRow uses; the unfilled rest is the muted ink, which holds 3:1 against the base in both themes (the border token is 1.3:1 on dark).
  const on = isDark ? brand.cyanLight : colors.txPrimary
  const off = colors.txMuted
  return (
    <View className="min-h-[52px] flex-row items-center gap-1.5 pt-2">
      <View style={{ width: 44 }}>
        {onBack ? <IconButton icon={ChevronLeft} label={t('onboarding.back')} variant="ghost" size="md" onPress={onBack} /> : null}
      </View>
      <View
        className="flex-1 flex-row gap-1.5"
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={t('onboarding.progress', { current: step, total })}
        accessibilityValue={{ min: 1, max: total, now: step }}
      >
        {Array.from({ length: total }, (_, i) => (
          <View key={i} testID={i < step ? 'progress-on' : 'progress-off'} className="h-[5px] flex-1 rounded-full" style={{ backgroundColor: i < step ? on : off }} />
        ))}
      </View>
      <View style={{ minWidth: 44 }} className="items-end">
        {onSkip ? <Button variant="ghost" size="sm" title={t('onboarding.skip')} onPress={onSkip} disabled={skipDisabled} /> : null}
      </View>
    </View>
  )
}
