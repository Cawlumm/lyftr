import { Pressable, ScrollView } from 'react-native'
import { useTranslation } from '@lyftr/shared'
import { useTheme } from '../../theme/useTheme'
import { ChevronDown } from '../ui/icons'
import { interactive, PRESS } from '../ui/interaction'
import { AppText } from '../ui/Typography'
import { answerWords } from './answerWords'
import { ASSUMED } from './starterRequest'
import { QUESTIONS, type Answers, type QuestionKey } from './useOnboardingFlow'

// The answers a plan was built from, each the way to change it. A skipped one says what the plan took
// it to be.
export function AnswerChips({ answers, onChange }: { answers: Answers; onChange: (step: QuestionKey) => void }) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const taken: Answers = {
    goal: answers.goal ?? ASSUMED.goal,
    experience: answers.experience ?? ASSUMED.experience,
    days_per_week: answers.days_per_week ?? ASSUMED.days_per_week,
    place: answers.place ?? 'none',
    equipment: answers.equipment,
  }
  return (
    // One row, to the page's edges, so the plan under it starts as high as it can.
    <ScrollView testID="answer-chips" horizontal showsHorizontalScrollIndicator={false} className="-mx-5 grow-0" contentContainerClassName="gap-2 px-5">
      {QUESTIONS.map((step) => {
        const words = answerWords(t, step, taken)
        return (
          <Pressable
            key={step}
            testID={`answer-${step}`}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.plan.changeAnswer', { answer: words })}
            onPress={() => onChange(step)}
            className={`min-h-[44px] flex-row items-center gap-1.5 rounded-full border border-surface-border bg-surface-raised px-3.5 ${PRESS.control} ${interactive('hover:bg-surface-muted')}`}
          >
            <AppText variant="bodySemibold" className="shrink text-sm">{words}</AppText>
            <ChevronDown size={14} color={colors.txMuted} />
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
