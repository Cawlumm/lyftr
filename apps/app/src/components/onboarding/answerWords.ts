import { countParams, type Translate } from '@lyftr/shared'
import { GOAL_OPTIONS } from './options'
import type { Answers, QuestionKey } from './useOnboardingFlow'

// An answer in a few words that stand on their own, away from the question. '' when it was skipped.
export function answerWords(t: Translate, step: QuestionKey, { goal, experience, days_per_week: days, place }: Answers, short = true): string {
  switch (step) {
    case 'goal': {
      const key = GOAL_OPTIONS.find((o) => o.value === goal)?.labelKey
      return key ? (t(key) as string) : ''
    }
    case 'experience':
      return experience ? (t(`onboarding.answers.experience.${experience}`) as string) : ''
    case 'days':
      return days === null ? '' : (t(short ? 'onboarding.days.option' : 'onboarding.building.days', countParams(days)) as string)
    case 'where':
      return place ? (t(`onboarding.answers.gear.${place}`) as string) : ''
  }
}
