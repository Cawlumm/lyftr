import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { Arrive } from '../ui/Arrive'
import { Choice, ChoiceGroup } from '../ui/choice'
import { ChevronRight } from '../ui/icons'
import { AppText } from '../ui/Typography'
import { DaysOrigin } from './FlyingObject'
import { OnboardingStep } from './OnboardingStep'
import { DAYS_OPTIONS, type Days } from './options'
import { useRoom } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  days: Days | null
  onAnswer: (days: Days) => void
}

const GAP = 12

// Words beside each number, so nobody has to know what is usual.
export function DaysStep({ days, onAnswer, ...frame }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { room, onWords } = useRoom()
  const height = Math.round(Math.max(52, Math.min((room - GAP * (DAYS_OPTIONS.length - 1)) / DAYS_OPTIONS.length, 76)))
  return (
    <OnboardingStep {...frame} title={t('onboarding.days.title')} subtitle={t('onboarding.days.subtitle')} onWords={onWords}>
      <ChoiceGroup label={t('onboarding.days.title')}>
        {DAYS_OPTIONS.map((d, i) => (
          <Arrive key={d} at={i + 1}>
            <Choice
              testID={`days-${d}`}
              label={t('onboarding.days.option', { count: d })}
              detail={t(`onboarding.days.options.${d}`)}
              selected={days === d}
              onPress={() => onAnswer(d)}
              radius={20}
              minHeight={height}
              fill="left"
            >
              <DaysOrigin days={d} />
              <View className="grow flex-row items-center gap-3 py-2 pl-4 pr-3.5" style={{ minHeight: height }}>
                <AppText variant="numeric" className="text-[28px] leading-[32px]" style={{ minWidth: 28, color: colors.txPrimary }}>{d}</AppText>
                <AppText variant="bodySemibold" className="flex-1">{t(`onboarding.days.options.${d}`)}</AppText>
                <ChevronRight size={18} color={colors.txMuted} />
              </View>
            </Choice>
          </Arrive>
        ))}
      </ChoiceGroup>
    </OnboardingStep>
  )
}
