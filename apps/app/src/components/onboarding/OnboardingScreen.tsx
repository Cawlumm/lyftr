import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as Localization from 'expo-localization'
import { restAlertOfferAfter, type ProgramDay, type SessionOwner } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useSettingsReady } from '../../lib/useSettingsReady'
import { restAlertOfferNow, restAlertPhone, useRestAlert } from '../../lib/restAlert'
import { startProgramDay } from '../../lib/startProgramDay'
import { Sky } from '../ui/Sky'
import { BuildingStep } from './BuildingStep'
import { defaultWeightUnit } from './defaultWeightUnit'
import { EquipmentStep } from './EquipmentStep'
import { DAYS_ORIGIN } from './FlyingObject'
import { FirstWorkoutStep } from './FirstWorkoutStep'
import { GoalStep } from './GoalStep'
import { clearFlow, loadFlow, saveFlow } from './onboardingDraft'
import type { WeightUnit } from './options'
import { OnboardingStage } from './OnboardingStage'
import { preloadOnboardingArt } from './preloadSteps'
import { RestBuzzStep } from './RestBuzzStep'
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
  const [initial, setInitial] = useState<{ flow: FlowState; fresh: boolean } | null>(null)
  useEffect(() => {
    if (!settingsReady) return
    let live = true
    void loadFlow(draftOwner(), useSettingsStore.getState().settings).then((loaded) => {
      if (live) setInitial(loaded)
    })
    return () => {
      live = false
    }
  }, [settingsReady])
  return initial ? <OnboardingFlow initial={initial.flow} fresh={initial.fresh} /> : <View className="flex-1 bg-surface-base"><Sky /></View>
}

// Too soon after a step arrived for a second tap on the same spot to be meant for it.
const DOUBLE_TAP_MS = 400

const partFor = (reached: boolean, answered: boolean) => (!reached ? null : answered ? 'answer' : 'skip')

// The five steps, driven by the flow reducer. Continue moves at once and the answers are saved
// behind it (useSaveOnboarding): a save that fails is told on the question that is up, with Try
// again, and nothing is lost, because finishing keeps every answer on the phone and the store sends
// them with onboarding_done. The route guard flips as they are kept, with no network, so there is
// no navigation here. Starting the workout fills the session first, and the guard then opens the running workout
// instead of Home (app/_layout.tsx).
function OnboardingFlow({ initial, fresh }: { initial: FlowState; fresh: boolean }) {
  const flow = useOnboardingFlow(initial)
  const { save, stop, retry, error: behindError } = useSaveOnboarding()
  const finishOnboarding = useSettingsStore((s) => s.finishOnboarding)
  const settingsUnit = useSettingsStore((s) => s.settings.weight_unit)
  const { state, step } = flow
  const unit = state.unit ?? settingsUnit
  const { answers, listOpen, program } = state

  useEffect(() => {
    preloadOnboardingArt(STEPS[initial.index])
  }, [initial.index])

  const done = useRef(false)
  useEffect(() => {
    if (!done.current) saveFlow(draftOwner(), state)
  }, [state])

  const answered = [answers.goal !== null, answers.days_per_week !== null || answers.experience !== null, answers.equipment.length > 0] as const

  // The page that offers the buzz at the end of a rest is up, holding the choice made on the plan.
  const [buzzFor, setBuzzFor] = useState<{ day: ProgramDay | null } | null>(null)
  const arrivedAt = useRef(0)
  useEffect(() => {
    arrivedAt.current = Date.now()
  }, [step, listOpen, buzzFor])

  const onContinue = useCallback(() => {
    if (!flow.canContinue) return
    // The button does not move between questions, and this one can be continued with nothing
    // picked: the second half of a double tap must not skip it.
    if (step === 'training' && !answered[1] && Date.now() - arrivedAt.current < DOUBLE_TAP_MS) return
    if (step === 'where' && answers.place === 'custom' && !listOpen) {
      flow.openList()
      return
    }
    const payload = stepPayload(step, answers)
    // The last question also settles the unit, from the device's region; the last screen can change it.
    if (step === 'where') flow.setUnit(deviceUnit())
    save(step === 'where' ? { ...payload, weight_unit: deviceUnit() } : payload)
    flow.next()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow, step, answers, listOpen, save])

  const onSkip = useCallback(() => {
    if (step === 'where') {
      flow.setUnit(deviceUnit())
      save({ weight_unit: deviceUnit() })
    }
    flow.skip()
  }, [flow, step, save])

  const onBack = flow.back

  // A session this plan already started is a tap whose answer was lost (the app closed on it): it
  // is not a workout anyone is in, so it is started again or dropped with the choice made now. Any
  // other running workout is kept.
  // Two taps in one frame both get here.
  const finishing = useRef(false)
  const finish = useCallback(
    async (day: ProgramDay | null) => {
      if (finishing.current) return
      finishing.current = true
      try {
        const { session, cancelSession } = useWorkoutSession.getState()
        const ours = !!session && !!program && session.program_id === program.id
        const starting = !!day && !!program && (!session || ours)
        if (starting) {
          haptic.commit()
          startProgramDay(program, day)
        } else if (ours) {
          cancelSession()
        }
        stop()
        done.current = true
        const kept = await finishOnboarding({ ...stepPayload('goal', answers), ...stepPayload('training', answers), ...stepPayload('where', answers), weight_unit: unit })
        // A phone that could not keep the answers keeps the draft, to carry on from after a restart.
        if (kept) clearFlow()
      } finally {
        finishing.current = false
      }
    },
    [program, answers, unit, stop, finishOnboarding],
  )

  // Between the plan and the first workout, on an iPhone that has not been asked: the page that
  // offers the buzz at the end of a rest. It holds the choice made on the plan ("Start" or "Not
  // now") and carries it out whichever way it is answered, so it blocks nothing.
  const [asking, setAsking] = useState(false)
  const choosing = useRef(false)
  const choose = useCallback(
    async (day: ProgramDay | null) => {
      if (choosing.current) return
      choosing.current = true
      try {
        if (await restAlertOfferNow('setup')) setBuzzFor({ day })
        else await finish(day)
      } finally {
        choosing.current = false
      }
    },
    [finish],
  )
  const answerBuzz = useCallback(
    async (answer: 'turn_on' | 'not_now') => {
      // The page's button stands where "Start workout" stood: the second half of a double tap on
      // that one must not answer this one, least of all with the system's question.
      if (!buzzFor || choosing.current || Date.now() - arrivedAt.current < DOUBLE_TAP_MS) return
      choosing.current = true
      try {
        void useRestAlert.getState().setOffer(restAlertOfferAfter('setup', answer))
        if (answer === 'turn_on') {
          setAsking(true)
          // Waited for, so the system's question stands over this page and not over the workout.
          await restAlertPhone.ask()
        }
        await finish(buzzFor.day)
      } finally {
        choosing.current = false
        setAsking(false)
      }
    },
    [buzzFor, finish],
  )

  const canGoBack = listOpen || step === 'training' || step === 'where'
  useHardwareBack(canGoBack ? onBack : undefined)

  const frame = { step: state.index + 1, total: STEPS.length, onBack: canGoBack ? onBack : undefined, onSkip, onContinue, error: behindError, onRetry: retry }

  const reached = STEPS.indexOf(step)
  const place = answers.place === 'custom' ? `equipment:${answers.equipment[0]}` : `place:${answers.place}`
  return (
    <OnboardingStage
      step={step}
      listOpen={listOpen}
      fresh={fresh}
      parts={[partFor(reached > 0, answered[0]), partFor(reached > 1, answered[1]), partFor(reached > 2, answered[2])]}
      origins={[`goal:${answers.goal}`, answers.experience ? `experience:${answers.experience}` : DAYS_ORIGIN, place]}
    >
      <>{current()}</>
    </OnboardingStage>
  )

  function current() {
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
          />
        )
      case 'plan':
        if (buzzFor) {
          return <RestBuzzStep step={frame.step} total={frame.total} busy={asking} onTurnOn={() => void answerBuzz('turn_on')} onNotNow={() => void answerBuzz('not_now')} />
        }
        return program ? (
          <FirstWorkoutStep
            step={frame.step}
            total={frame.total}
            program={program}
            answers={answers}
            unit={unit}
            onChangeUnit={(u) => {
              flow.setUnit(u)
              save({ weight_unit: u })
            }}
            onStart={(day) => void choose(day)}
            onNotNow={() => void choose(null)}
          />
        ) : null
    }
  }
}
