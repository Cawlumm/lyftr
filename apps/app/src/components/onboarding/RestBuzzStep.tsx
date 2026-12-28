import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Icon } from '../ui/Icon'
import { Smartphone } from '../ui/icons'
import { OnboardingStep } from './OnboardingStep'
import type { StepFrame } from './stepProps'

interface Props extends Pick<StepFrame, 'step' | 'total'> {
  onTurnOn: () => void
  onNotNow: () => void
  busy: boolean
}

// The page between the plan and the first workout, on an iPhone that has not been asked yet:
// what the buzz is for, and two ways on. Neither blocks; only "Turn on" brings the system's
// question, and "Not now" is asked once more at the first rest and then never.
export function RestBuzzStep({ step, total, onTurnOn, onNotNow, busy }: Props) {
  const { t } = useTranslation()
  const { accent } = useTheme()
  return (
    <OnboardingStep
      step={step}
      total={total}
      title={t('workouts.rest.buzz.title')}
      subtitle={t('workouts.rest.buzz.subtitle')}
      cta={{ label: t('workouts.rest.buzz.turnOn'), onPress: onTurnOn, busy, arrow: false }}
      others={[{ label: t('workouts.rest.buzz.notNow'), onPress: onNotNow, disabled: busy }]}
    >
      <View testID="rest-buzz-step" className="flex-1 items-center justify-center" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View className="h-28 w-28 items-center justify-center rounded-[32px] border border-surface-border bg-surface-raised">
          <Icon icon={Smartphone} size={52} color={accent} />
        </View>
      </View>
    </OnboardingStep>
  )
}
