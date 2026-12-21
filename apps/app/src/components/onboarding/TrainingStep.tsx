import { View } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { ChoiceGroup, ChoiceRow } from '../ui/ChoiceRow'
import { IconTileGroup } from '../ui/IconTileGroup'
import { AppText } from '../ui/Typography'
import { Arrive } from '../ui/Arrive'
import { DaysOrigin, FlyingObject } from './FlyingObject'
import { OnboardingStep } from './OnboardingStep'
import { DAYS_OPTIONS, EXPERIENCE_OPTIONS, type Days, type Experience } from './options'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  days: Days | null
  experience: Experience | null
  onDays: (d: Days) => void
  onExperience: (e: Experience) => void
}

export function TrainingStep({ days, experience, onDays, onExperience, onContinue, error, onRetry, ...frame }: Props) {
  const { t } = useTranslation()
  const dayOptions = DAYS_OPTIONS.map((d) => ({ value: String(d), label: t('onboarding.training.days.option', { count: d }) }))
  return (
    <OnboardingStep
      {...frame}
      title={t('onboarding.training.title')}
      subtitle={t('onboarding.training.subtitle')}
      cta={{ label: t('onboarding.continue'), onPress: onContinue }}
      error={error}
      onRetry={onRetry}
    >
      <View className="gap-6">
        <Arrive at={1} className="gap-3">
          <AppText variant="heading" headingLevel={2} className="text-[17px]">{t('onboarding.training.days.label')}</AppText>
          <DaysOrigin />
          <IconTileGroup
            layout="chip"
            label={t('onboarding.training.days.label')}
            options={dayOptions}
            value={days === null ? null : String(days)}
            onChange={(v) => onDays(Number(v) as Days)}
          />
        </Arrive>
        <View className="gap-3">
          <Arrive at={2}><AppText variant="heading" headingLevel={2} className="text-[17px]">{t('onboarding.training.experience.label')}</AppText></Arrive>
          <ChoiceGroup label={t('onboarding.training.experience.label')}>
            {EXPERIENCE_OPTIONS.map((o, i) => (
              <Arrive key={o.value} at={i + 2}>
                <ChoiceRow
                  testID={`experience-${o.value}`}
                  size="md"
                  hue={o.hue}
                  label={t(o.labelKey)}
                  detail={t(o.detailKey)}
                  selected={experience === o.value}
                  onPress={() => onExperience(o.value)}
                  object={<FlyingObject id={`experience:${o.value}`} part={1} objectKey={o.objectKey} size={84} />}
                />
              </Arrive>
            ))}
          </ChoiceGroup>
        </View>
      </View>
    </OnboardingStep>
  )
}
