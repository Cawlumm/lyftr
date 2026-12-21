import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as Localization from 'expo-localization'
import type { ProgramDay, SessionOwner } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useSettingsReady } from '../../lib/useSettingsReady'
import { startProgramDay } from '../../lib/startProgramDay'
import { BuildingStep } from './BuildingStep'
import { defaultWeightUnit } from './defaultWeightUnit'
import { EquipmentStep } from './EquipmentStep'
import { FirstWorkoutStep } from './FirstWorkoutStep'
import { GoalStep } from './GoalStep'
import { clearFlow, loadFlow, saveFlow } from './onboardingDraft'
import type { WeightUnit } from './options'
import { preloadOnboardingArt } from './preloadSteps'
import { TrainingStep } from './TrainingStep'
import { useHardwareBack } from './useHardwareBack'
import { STEPS, stepPayload, useOnboardingFlow, type FlowState } from './useOnboardingFlow'
import { useSaveOnboarding } from './useSaveOnboarding'
import { WhereStep } from './WhereStep'

const draftOwner = (): SessionOwner | null => {
  const user = useAuthStore.getState().user
  return user ? { user_id: user.id, server_url: useServerStore.getState().serverUrl } : null
}
const deviceUnit = (): WeightUnit => defaultWeightUnit(Localization.getLocales()[0])

// Reads where this account left off before drawing a step, so a reload opens on its own step and
// never shows the first one in passing.
export function OnboardingScreen() {
  const { ready: settingsReady } = useSettingsReady()
  const [initial, setInitial] = useState<FlowState | null>(null)
  useEffect(() => {
    if (!settingsReady) return
    let live = true
    void loadFlow(draftOwner(), useSettingsStore.getState().settings).then((flow) => {
      if (live) setInitial(flow)
    })
    return () => {
      live = false
    }
  }, [settingsReady])
  return initial ? <OnboardingFlow initial={initial} /> : <View className="flex-1 bg-surface-base" />
}

// The five steps, driven by the flow reducer and saved through the settings store. Each Continue
// saves that step's answers, then moves; a failed save stays put with its error. The last step
// sends onboarding_done and nothing else: the route guard flips when the account answers with
// onboarded_at, so there is no navigation here. Starting the workout fills the session first, and
// the guard then opens the running workout instead of Home (app/_layout.tsx).
function OnboardingFlow({ initial }: { initial: FlowState }) {
  const flow = useOnboardingFlow(initial)
  const { save, retry, busy, error, reset } = useSaveOnboarding()
  const unitSave = useSaveOnboarding()
  const unit = useSettingsStore((s) => s.settings.weight_unit)
  const { state, step } = flow
  const { answers, listOpen, program } = state

  useEffect(() => {
    preloadOnboardingArt(STEPS[initial.index])
  }, [initial.index])

  const done = useRef(false)
  useEffect(() => {
    if (!done.current) saveFlow(draftOwner(), state)
  }, [state])

  const onContinue = useCallback(() => {
    if (!flow.canContinue) return
    if (step === 'where' && answers.place === 'custom' && !listOpen) {
      reset()
      flow.openList()
      return
    }
    const payload = stepPayload(step, answers)
    // The last question also settles the unit, from the device's region; the last screen can change it.
    void save(step === 'where' ? { ...payload, weight_unit: deviceUnit() } : payload, flow.next)
  }, [flow, step, answers, listOpen, save, reset])

  const onSkip = useCallback(() => {
    if (step === 'where') {
      void save({ weight_unit: deviceUnit() }, flow.skip)
      return
    }
    reset()
    flow.skip()
  }, [flow, step, reset, save])

  const onBack = useCallback(() => {
    reset()
    flow.back()
  }, [flow, reset])

  // A session this plan already started is a tap whose answer was lost (the app closed on it): it
  // is not a workout anyone is in, so it is started again or dropped with the choice made now. Any
  // other running workout is kept.
  const lastFinish = useRef<ProgramDay | null>(null)
  const finish = useCallback(
    async (day: ProgramDay | null) => {
      if (busy) return
      lastFinish.current = day
      const { session, cancelSession } = useWorkoutSession.getState()
      const ours = !!session && !!program && session.program_id === program.id
      const starting = !!day && !!program && (!session || ours)
      if (starting) {
        haptic.commit()
        startProgramDay(program, day)
      } else if (ours) {
        cancelSession()
      }
      const saved = await save({ onboarding_done: true }, () => {
        done.current = true
        clearFlow()
      })
      if (!saved && starting) cancelSession()
    },
    [busy, program, save],
  )

  const canGoBack = listOpen || step === 'training' || step === 'where'
  useHardwareBack(canGoBack ? onBack : undefined)

  const frame = { step: state.index + 1, total: STEPS.length, onBack: canGoBack ? onBack : undefined, onSkip, onContinue, busy, error, onRetry: retry }

  switch (step) {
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
    case 'where':
      return listOpen ? (
        <EquipmentStep {...frame} equipment={answers.equipment} onToggle={flow.toggleEquipment} />
      ) : (
        <WhereStep {...frame} place={answers.place} onChange={flow.setPlace} />
      )
    case 'building':
      return (
        <BuildingStep
          step={frame.step}
          total={frame.total}
          answers={answers}
          clientId={state.clientId}
          unsettled={state.unsettled}
          onUnsettled={flow.setUnsettled}
          program={program}
          onBuilt={flow.built}
          onDone={flow.next}
          onChangeAnswers={onBack}
          onWithoutPlan={() => void finish(null)}
          busy={busy}
          error={error}
        />
      )
    case 'plan':
      return program ? (
        <FirstWorkoutStep
          step={frame.step}
          total={frame.total}
          program={program}
          answers={answers}
          unit={unit}
          onChangeUnit={(u) => void unitSave.save({ weight_unit: u }, () => {})}
          onStart={(day) => void finish(day)}
          onNotNow={() => void finish(null)}
          busy={busy}
          error={error ?? unitSave.error}
          onRetry={error ? () => void finish(lastFinish.current) : unitSave.retry}
        />
      ) : null
  }
}
