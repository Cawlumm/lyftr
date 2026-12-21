import { useCallback, useEffect, useRef } from 'react'
import * as Localization from 'expo-localization'
import { BuildingStep } from './BuildingStep'
import { defaultWeightUnit } from './defaultWeightUnit'
import { EquipmentStep } from './EquipmentStep'
import { GoalStep } from './GoalStep'
import { PlanStep } from './PlanStep'
import { TrainingStep } from './TrainingStep'
import { UnitsStep } from './UnitsStep'
import { stepPayload, unitPayload, useSaveOnboarding } from './useSaveOnboarding'
import { useOnboardingFlow } from './useOnboardingFlow'
import { preloadOnboardingArt } from './preloadSteps'

// The six steps, driven by the flow reducer and saved through the settings store. Each
// Continue saves that step's answers, then moves; a failed save stays put with its error. The
// last CTA sends onboarding_done and nothing else: the route guard flips when the account
// answers with onboarded_at, so there is no navigation here.
export function OnboardingScreen() {
  const flow = useOnboardingFlow()
  const { save, retry, busy, error, reset } = useSaveOnboarding()
  const { answers } = flow
  const firstStep = useRef(flow.step).current
  useEffect(() => {
    preloadOnboardingArt(firstStep)
  }, [firstStep])

  const onContinue = useCallback(() => {
    if (!flow.canContinue) return
    // Units is always asked as a pick: Continue saves what the row shows, the device default if untouched.
    const unit = flow.answers.unit ?? defaultWeightUnit(Localization.getLocales()[0])
    const payload = flow.step === 'units' ? unitPayload(unit) : stepPayload(flow.step, flow.payload())
    void save(flow.isLast ? { onboarding_done: true } : payload, flow.isLast ? () => {} : flow.next)
  }, [flow, save])
  const onSkip = useCallback(() => {
    if (flow.step === 'units') {
      // The row showed the device default as picked; skipping keeps what was shown, so the account never disagrees with the screen.
      void save(unitPayload(defaultWeightUnit(Localization.getLocales()[0])), flow.next)
      return
    }
    reset()
    flow.skip()
  }, [flow, reset, save])
  const onBack = useCallback(() => {
    reset()
    flow.back()
  }, [flow, reset])

  const frame = {
    step: flow.index + 1,
    total: flow.total,
    onBack: flow.isFirst || flow.step === 'plan' ? undefined : onBack,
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
    case 'units':
      return <UnitsStep {...frame} unit={answers.unit ?? defaultWeightUnit(Localization.getLocales()[0])} onChange={(u) => flow.setAnswer('unit', u)} />
    case 'building':
      return <BuildingStep step={frame.step} total={frame.total} answers={answers} clientId={flow.clientId} program={flow.program} onBuilt={flow.built} onSkip={flow.next} onDone={flow.next} />
    case 'plan':
      return <PlanStep {...frame} program={flow.program} goal={answers.goal} days={answers.days_per_week} equipment={answers.equipment} />
  }
}
