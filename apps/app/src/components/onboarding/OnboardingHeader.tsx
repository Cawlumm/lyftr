import type { ReactNode } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslation } from '@lyftr/shared'
import { LYFTR_BAR } from '../../theme/lyftrMotion'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { ChevronLeft } from '../ui/icons'
import { TOUCH_MIN } from '../ui/interaction'
import { useStage } from './stage'
import { useChrome } from './useLeaving'

export interface HeaderProps {
  /** 1-based position of this step, and how many there are. No position: the screen is no step. */
  step?: number
  total: number
  /** Back goes one step; omit it where there is nothing before (the first step shows no chevron). */
  onBack?: () => void
  /** Skip leaves the question unanswered and moves on. */
  onSkip?: () => void
  /** A drawn progress bar, where no stage draws the barbell. */
  bar?: ReactNode
  /** Room kept for Skip, shown or not. */
  skipRoom?: number
}

// The top of every step: Back, room for the barbell that is the progress, Skip. The bar itself is
// drawn by the stage, over the steps, because it outlives them; what it means is said here.
export function OnboardingHeader({ step, total, onBack, onSkip, bar, skipRoom = TOUCH_MIN }: HeaderProps) {
  const { t } = useTranslation()
  const stage = useStage()
  const chrome = useChrome()
  const { header } = LYFTR_BAR
  const band = stage?.headerBand ?? header.band
  const centre = stage?.compact ? header.compact.y : header.y
  return (
    <Animated.View style={chrome}>
      <View className="flex-row justify-between" style={{ height: band, paddingTop: centre - 22 }}>
        {/* In px: h-11 is 38 on a phone, where a rem is 14, and Android drops touches outside a parent. */}
        <View className="items-center justify-center" style={{ width: TOUCH_MIN, height: TOUCH_MIN }}>
          {onBack ? <IconButton icon={ChevronLeft} label={t('onboarding.back')} variant="ghost" size="lg" onSky onPress={onBack} /> : null}
        </View>
        {step === undefined ? <View className="h-11 flex-1" /> : (
          <View
            className="h-11 flex-1 justify-center px-1"
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('onboarding.progress', { current: step, total })}
            accessibilityValue={{ min: 1, max: total, now: step }}
          >
            {bar}
          </View>
        )}
        <View style={{ minWidth: skipRoom, height: TOUCH_MIN }} className="items-end justify-center">
          {onSkip ? <Button variant="ghost" size="sm" onSky flushEnd title={t('onboarding.skip')} onPress={onSkip} /> : null}
        </View>
      </View>
    </Animated.View>
  )
}
