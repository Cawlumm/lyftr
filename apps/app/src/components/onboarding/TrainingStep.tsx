import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup } from '../ui/choice'
import { ChoiceRow, rowArt } from '../ui/ChoiceRow'
import { AppText } from '../ui/Typography'
import { Arrive } from '../ui/Arrive'
import { DayPicker } from './DayPicker'
import { DaysOrigin, FlyingObject } from './FlyingObject'
import { OnboardingStep } from './OnboardingStep'
import { phoneOffered } from '../../lib/lyftr'
import { EXPERIENCE_OPTIONS, type Days, type Experience } from './options'
import { useCompact } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  days: Days | null
  experience: Experience | null
  onDays: (d: Days) => void
  onExperience: (e: Experience) => void
}

export function TrainingStep({ days, experience, onDays, onExperience, onContinue, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const compact = useCompact()
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.training.title')}
      subtitle={t('onboarding.training.subtitle')}
      cta={{ label: t('onboarding.continue'), onPress: onContinue }}
      error={error}
      onRetry={onRetry}
    >
      <View className="gap-8">
        <Arrive at={1}>
          <DaysOrigin />
          <DayPicker label={t('onboarding.training.title')} value={days} onChange={onDays} />
        </Arrive>
        <View className="gap-3">
          <Arrive at={2}><AppText variant="heading" headingLevel={2} style={{ fontSize: 20, lineHeight: 26, letterSpacing: -0.3 }}>{t('onboarding.training.experience.label')}</AppText></Arrive>
          <ChoiceGroup label={t('onboarding.training.experience.label')}>
            {EXPERIENCE_OPTIONS.map((o, i) => (
              <Arrive key={o.value} at={i + 2}>
                <ChoiceRow
                  testID={`experience-${o.value}`}
                  compact={compact}
                  label={t(o.labelKey)}
                  detail={t(phoneOffered && o.value === 'some' ? 'onboarding.training.experience.some.detailPhone' : o.detailKey)}
                  selected={experience === o.value}
                  onPress={() => onExperience(o.value)}
                  object={<FlyingObject id={`experience:${o.value}`} part={1} objectKey={o.objectKey} size={rowArt(compact)} />}
                />
              </Arrive>
            ))}
          </ChoiceGroup>
        </View>
      </View>
    </OnboardingStep>
  )
}
