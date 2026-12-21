import { Platform, ScrollView, View } from 'react-native'
import type { ReactNode } from 'react'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { ContentColumn } from '../ui/ContentColumn'
import { IconButton } from '../ui/IconButton'
import { ArrowRight, ChevronLeft } from '../ui/icons'
import { KeyboardAvoid } from '../ui/KeyboardAvoid'
import { AppText } from '../ui/Typography'

interface Props {
  /** 1-based position of this step, and how many there are. */
  step: number
  total: number
  title: string
  subtitle?: string
  /** Back goes one step; omit it where there is nothing before (the first step shows no chevron). */
  onBack?: () => void
  /** Skip leaves the question unanswered and moves on. */
  onSkip?: () => void
  /** Omit while the step is working on its own (the building step): there is nothing to press yet. */
  cta?: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; /** Shows the arrow after the label. */ arrow?: boolean }
  /** A quiet way out under the error, for a step that must never trap someone. */
  escape?: { label: string; onPress: () => void }
  /** What the last save said, above the CTA it came from; Try again runs `onRetry`. */
  error?: string | null
  onRetry?: () => void
  children: ReactNode
}

// The one scaffold every onboarding step is drawn in: segmented progress with Back and Skip, the
// question, a body that scrolls, and the pill call to action pinned above the keyboard. Copy comes
// in as props; only the chrome's own words (Back, Skip, progress) are read here.
export function OnboardingStep({ step, total, title, subtitle, onBack, onSkip, cta, escape, error, onRetry, children }: Props) {
  const { t } = useTranslation()
  const { isDark, colors, brand } = useTheme()
  // The pick's colour, the same token a chosen ChoiceRow uses; the unfilled rest is the muted ink, which holds 3:1 against the base in both themes (the border token is 1.3:1 on dark).
  const on = isDark ? brand.cyanLight : colors.txPrimary
  const off = colors.txMuted
  return (
    <SafeAreaView className="flex-1 bg-surface-base" edges={['top', 'bottom']}>
      <ContentColumn role={Platform.OS === 'web' ? 'main' : undefined} maxWidth="narrow">
        <KeyboardAvoid>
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
              {onSkip ? <Button variant="ghost" size="sm" title={t('onboarding.skip')} onPress={onSkip} disabled={cta?.busy} /> : null}
            </View>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 28 }}>
            <View className="gap-6 pt-6">
              <View className="gap-2">
                <AppText variant="title" headingLevel={1} className="text-[32px] leading-[34px]">{title}</AppText>
                {subtitle ? <AppText variant="body" color="secondary">{subtitle}</AppText> : null}
              </View>
              {children}
            </View>
          </ScrollView>

          <View className="gap-3 pb-5 pt-3">
            {error ? (
              <View className="gap-2">
                <Alert variant="error" size="compact">{error}</Alert>
                {onRetry ? <Button variant="secondary" size="sm" title={t('common.tryAgain')} onPress={onRetry} /> : null}
              </View>
            ) : null}
            {cta ? (
            <Button
              size="pill"
              title={cta.label}
              onPress={cta.onPress}
              disabled={cta.disabled}
              loading={cta.busy}
              loadingTitle={cta.label}
              numberOfLines={1}
              trailingIcon={cta.arrow === false ? undefined : ArrowRight}
            />
            ) : null}
            {escape ? <Button variant="ghost" size="sm" title={escape.label} onPress={escape.onPress} /> : null}
          </View>
        </KeyboardAvoid>
      </ContentColumn>
    </SafeAreaView>
  )
}
