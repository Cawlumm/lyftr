import { useEffect, useId, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { dayLabel, isDayStartable, nextStartableDay, useTranslation, weightShort, type Program, type ProgramDay } from '@lyftr/shared'
import { STEP_MOTION } from '../../theme/lyftrMotion'
import { router } from 'expo-router'
import { phoneOffered } from '../../lib/lyftr'
import { preloadWorkout } from '../../lib/preloadRoutes'
import { TextLink } from '../train/TextLink'
import { linkProps } from '../ui/link'
import { useTheme } from '../../theme/useTheme'
import { ChevronRight, Play } from '../ui/icons'
import { interactive, PRESS } from '../ui/interaction'
import { CHOICE } from '../ui/objects/hues'
import { Sheet, SheetHead } from '../ui/Sheet'
import { AppText } from '../ui/Typography'
import { DayCard } from './DayCard'
import { OnboardingStep } from './OnboardingStep'
import type { WeightUnit } from './options'
import { PlanArrival } from './PlanArrival'
import { ASSUMED } from './starterPlan'
import type { StepFrame } from './stepProps'
import type { Answers } from './useOnboardingFlow'

interface Props extends Pick<StepFrame, 'step' | 'total'> {
  program: Program
  answers: Answers
  unit: WeightUnit
  onChangeUnit: (unit: WeightUnit) => void
  onStart: (day: ProgramDay) => void
  onNotNow: () => void
}

// The days after `day`, in the order they come round.
function daysAfter(program: Program, day: ProgramDay): ProgramDay[] {
  const days = (program.days ?? []).filter(isDayStartable)
  const at = days.indexOf(day)
  return [...days.slice(at + 1), ...days.slice(0, at)]
}

// The last step: the session to do first with its real exercises, the rest of the plan one tap
// away, and a button that starts it. A skipped question is described by what the plan assumed.
export function FirstWorkoutStep({ program, answers, unit, onChangeUnit, onStart, onNotNow, step, total }: Props) {
  const { t } = useTranslation()
  const { accent, colors, isDark } = useTheme()
  const [open, setOpen] = useState(false)
  const titleId = useId()
  useEffect(preloadWorkout, [])
  const first = nextStartableDay([program])?.day
  if (!first) return null
  const rest = daysAfter(program, first)
  const other: WeightUnit = unit === 'kg' ? 'lbs' : 'kg'
  const madeFor = t(`onboarding.plan.madeFor.${answers.experience ?? ASSUMED.experience}.${answers.place ?? 'none'}`)
  return (
    <>
      <OnboardingStep
        step={step}
        total={total}
        title={t('onboarding.plan.title')}
        subtitle={`${t('onboarding.plan.day', { total: answers.days_per_week ?? ASSUMED.days_per_week })} ${madeFor}`}
        cta={{ label: t('onboarding.plan.start'), onPress: () => onStart(first), icon: Play }}
        others={[{ label: t('onboarding.plan.notNow'), onPress: onNotNow }]}
        titleDelay={STEP_MOTION.card.titleDelay}
      >
        {phoneOffered ? (
          // Its own line under the subtitle, so that the link has a box of its own to be tapped in.
          <View className="-mb-2 -mt-3 flex-row">
            <TextLink title={t('onboarding.plan.howItWorks')} link={linkProps('/how-it-works', () => router.push('/how-it-works'))} />
          </View>
        ) : null}
        <PlanArrival card={<DayCard day={first} />}>
          <View className="mt-3 overflow-hidden rounded-[20px] border bg-surface-raised" style={{ borderColor: CHOICE[isDark ? 'dark' : 'light'].edge }}>
            {rest.length > 0 ? (
              <Pressable
                testID="plan-rest"
                accessibilityRole="button"
                onPress={() => setOpen(true)}
                className={`min-h-[52px] flex-row items-center justify-between gap-3 border-b border-surface-border px-4 py-3 ${PRESS.control} ${interactive('hover:bg-surface-muted', { inset: true })}`}
              >
                <AppText variant="bodySemibold" className="flex-1 text-sm" numberOfLines={2}>
                  {t('onboarding.plan.then', { days: rest.map((d) => dayLabel(d, d.order_index)).join(', ') })}
                </AppText>
                <ChevronRight size={18} color={colors.txMuted} />
              </Pressable>
            ) : null}
            <View className="min-h-12 flex-row items-center justify-between pl-4 pr-2">
              <AppText variant="bodySemibold" className="shrink text-sm">{t('onboarding.plan.weights', { unit: weightShort(unit) })}</AppText>
              <Pressable
                testID="plan-unit"
                accessibilityRole="button"
                accessibilityLabel={t('onboarding.plan.changeTo', { unit: weightShort(other) })}
                onPress={() => onChangeUnit(other)}
                className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-2 ${PRESS.control} ${interactive('hover:bg-surface-muted')}`}
              >
                <AppText variant="bodySemibold" className="text-sm" style={{ color: accent }}>{t('onboarding.plan.change')}</AppText>
              </Pressable>
            </View>
          </View>
        </PlanArrival>
      </OnboardingStep>
      <Sheet open={open} onClose={() => setOpen(false)} haptic="selection" labelledBy={titleId}>
        <SheetHead title={t('onboarding.plan.restTitle')} titleId={titleId} onClose={() => setOpen(false)} />
        <View className="px-[22px]">
          {/* Nothing inside takes focus, so the list itself does: the keyboard can then scroll it on the web. */}
          <ScrollView tabIndex={0} style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false}>
            <View className="gap-3 pb-2">
              {rest.map((d, i) => (
                <DayCard key={d.id ?? i} day={d} />
              ))}
            </View>
          </ScrollView>
        </View>
      </Sheet>
    </>
  )
}
