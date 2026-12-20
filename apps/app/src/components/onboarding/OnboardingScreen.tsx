import { useCallback } from 'react'
import { EquipmentStep } from './EquipmentStep'
import { GoalStep } from './GoalStep'
import { PlanStep } from './PlanStep'
import { TrainingStep } from './TrainingStep'
import { stepPayload, useSaveOnboarding } from './useSaveOnboarding'
import { useOnboardingFlow } from './useOnboardingFlow'

// The four steps, driven by the flow reducer and saved through the settings store. Each
// Continue saves that step's answers, then moves; a failed save stays put with its error. The
// last CTA sends onboarding_done and nothing else: the route guard flips when the account
// answers with onboarded_at, so there is no navigation here.
export function OnboardingScreen() {
  const flow = useOnboardingFlow()
  const { save, retry, busy, error, reset } = useSaveOnboarding()
  const { answers } = flow

  const onContinue = useCallback(() => {
    if (!flow.canContinue) return
    void save(flow.isLast ? { onboarding_done: true } : stepPayload(flow.step, flow.payload()), flow.isLast ? () => {} : flow.next)
  }, [flow, save])
  const onSkip = useCallback(() => {
    reset()
    flow.skip()
  }, [flow, reset])
  const onBack = useCallback(() => {
    reset()
    flow.back()
  }, [flow, reset])

  const frame = {
    step: flow.index + 1,
    total: flow.total,
    onBack: flow.isFirst ? undefined : onBack,
    onSkip: flow.isLast ? undefined : onSkip,
    onContinue,
    busy,
    error,
    onRetry: retry,
  }

  switch (flow.step) {
    case 'goal':
      return <GoalStep {...frame} goal={answers.goal} onChange={(g) => flow.setAnswer('goal', g)} />
    case 'training':
      return (
        <TrainingStep
          {...frame}
          days={answers.days_per_week}
          experience={answers.experience}
          onDays={(d) => flow.setAnswer('days_per_week', d)}
          onExperience={(e) => flow.setAnswer('experience', e)}
        />
      )
    case 'equipment':
      return <EquipmentStep {...frame} equipment={answers.equipment} onToggle={flow.toggleEquipment} />
    case 'plan':
      return <PlanStep {...frame} goal={answers.goal} days={answers.days_per_week} equipment={answers.equipment} />
  }
}
