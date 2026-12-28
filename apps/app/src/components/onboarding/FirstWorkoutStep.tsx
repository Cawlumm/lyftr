import { useEffect, useId, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { isDayStartable, nextStartableDay, useTranslation, type Program, type ProgramDay } from '@lyftr/shared'
import { STEP_MOTION } from '../../theme/lyftrMotion'
import { phoneOffered } from '../../lib/lyftr'
import { preloadWorkout } from '../../lib/preloadRoutes'
import { useTheme } from '../../theme/useTheme'
import { TextLink } from '../train/TextLink'
import { ChevronRight } from '../ui/icons'
import { interactive, PRESS } from '../ui/interaction'
import { linkProps } from '../ui/link'
import { Sheet, SheetHead } from '../ui/Sheet'
import { AppText } from '../ui/Typography'
import { AnswerChips } from './AnswerChips'
import { DayCard } from './DayCard'
import { OnboardingStep } from './OnboardingStep'
import { PlanArrival } from './PlanArrival'
import type { StepFrame } from './stepProps'
import type { Answers, QuestionKey } from './useOnboardingFlow'

interface Props extends Pick<StepFrame, 'step' | 'total'> {
  program: Program
  answers: Answers
  onChangeAnswer: (step: QuestionKey) => void
  onStart: (day: ProgramDay) => void
  onSave: () => void
}

// The plan: the answers it was built from, each a button that changes it, the day to do first with its
// real exercises, and the other days one tap away.
export function FirstWorkoutStep({ program, answers, onChangeAnswer, onStart, onSave, step, total }: Props) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  useEffect(preloadWorkout, [])
  const first = nextStartableDay([program])?.day
  if (!first) return null
  const days = (program.days ?? []).filter(isDayStartable)
  const rest = days.filter((d) => d !== first)
  const last = days.length
  return (
    <>
      <OnboardingStep
        step={step}
        total={total}
        title={t('onboarding.plan.title')}
        subtitle={t('onboarding.plan.subtitle')}
        cta={{ label: t('onboarding.plan.start'), onPress: () => onStart(first), arrow: false }}
        others={[{ label: t('onboarding.plan.save'), onPress: onSave }]}
        titleDelay={STEP_MOTION.card.titleDelay}
      >
        <AnswerChips answers={answers} onChange={onChangeAnswer} />
        <PlanArrival card={<DayCard day={first} number={days.indexOf(first) + 1} />}>
          {rest.length > 0 ? (
            <Pressable
              testID="plan-rest"
              accessibilityRole="button"
              onPress={() => setOpen(true)}
              className={`mt-3 min-h-[56px] flex-row items-center justify-between gap-3 rounded-2xl px-1 py-2 ${PRESS.control} ${interactive('hover:bg-surface-muted', { inset: true })}`}
            >
              <View className="flex-1">
                <AppText variant="bodySemibold">{t(last === 2 ? 'onboarding.plan.then.one' : last === 3 ? 'onboarding.plan.then.two' : 'onboarding.plan.then.more', { last })}</AppText>
                {/* Four days or more do not all fit with a day between them. */}
                <AppText variant="caption">{t(last <= 3 ? 'onboarding.plan.then.dayOff' : 'onboarding.plan.then.anyDays')}</AppText>
              </View>
              <ChevronRight size={18} color={colors.txMuted} />
            </Pressable>
          ) : null}
          {phoneOffered ? (
            <View className="flex-row px-1">
              <TextLink title={t('onboarding.plan.howItWorks')} link={linkProps('/how-it-works', () => router.push('/how-it-works'))} />
            </View>
          ) : null}
        </PlanArrival>
      </OnboardingStep>
      <Sheet open={open} onClose={() => setOpen(false)} haptic="selection" labelledBy={titleId}>
        <SheetHead title={t('onboarding.plan.restTitle')} titleId={titleId} onClose={() => setOpen(false)} />
        <View className="px-[22px]">
          {/* Nothing inside takes focus, so the list itself does: the keyboard can then scroll it on the web. */}
          <ScrollView tabIndex={0} style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false}>
            <View className="gap-3 pb-2">
              {rest.map((d, i) => (
                <DayCard key={d.id ?? i} day={d} number={days.indexOf(d) + 1} />
              ))}
            </View>
          </ScrollView>
        </View>
      </Sheet>
    </>
  )
}
