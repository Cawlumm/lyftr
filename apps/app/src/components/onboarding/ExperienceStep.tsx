import { useTranslation } from '@lyftr/shared'
import { Arrive } from '../ui/Arrive'
import { ChoiceGroup } from '../ui/choice'
import { ChoiceRow, rowArt } from '../ui/ChoiceRow'
import { FlyingObject } from './FlyingObject'
import { OnboardingStep } from './OnboardingStep'
import { EXPERIENCE_OPTIONS, type Experience } from './options'
import { useCompact } from './stage'
import type { StepFrame } from './stepProps'

interface Props extends StepFrame {
  experience: Experience | null
  onAnswer: (experience: Experience) => void
}

export function ExperienceStep({ experience, onAnswer, ...frame }: Props) {
  const { t } = useTranslation()
  const compact = useCompact()
  return (
    <OnboardingStep {...frame} title={t('onboarding.experience.title')} subtitle={t('onboarding.experience.subtitle')} middle>
      <ChoiceGroup label={t('onboarding.experience.title')}>
        {EXPERIENCE_OPTIONS.map((o, i) => (
          <Arrive key={o.value} at={i + 1}>
            <ChoiceRow
              testID={`experience-${o.value}`}
              compact={compact}
              label={t(o.labelKey)}
              detail={t(o.detailKey)}
              selected={experience === o.value}
              onPress={() => onAnswer(o.value)}
              object={<FlyingObject id={`experience:${o.value}`} part={1} objectKey={o.objectKey} size={rowArt(compact)} />}
            />
          </Arrive>
        ))}
      </ChoiceGroup>
    </OnboardingStep>
  )
}
