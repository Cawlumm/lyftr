import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as Localization from 'expo-localization'
import { restAlertOfferAfter, useAsyncAction, useTranslation, type ProgramDay, type SessionOwner } from '@lyftr/shared'
import type { Href } from 'expo-router'
import { opensAfterOnboarding } from '../../lib/afterOnboarding'
import { haptic } from '../../lib/haptics'
import { useAuthStore, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { useSettingsReady } from '../../lib/useSettingsReady'
import { restAlertExactDue, restAlertOfferNow, restAlertPhone, useRestAlert } from '../../lib/restAlert'
import { startProgramDay } from '../../lib/startProgramDay'
import { Sky } from '../ui/Sky'
import { BuildingStep } from './BuildingStep'
import { defaultWeightUnit } from './defaultWeightUnit'
import { DaysStep } from './DaysStep'
import { EquipmentStep } from './EquipmentStep'
import { ExperienceStep } from './ExperienceStep'
import { FirstWorkoutStep } from './FirstWorkoutStep'
import { GoalStep } from './GoalStep'
import { clearFlow, loadFlow, saveFlow } from './onboardingDraft'
import type { WeightUnit } from './options'
import { PLACE_EQUIPMENT, type Place } from './places'
import { removePlanOf } from './starterPlan'
import { emptyPlan } from './ownPlan'
import { OnboardingStage } from './OnboardingStage'
import { preloadOnboardingArt } from './preloadSteps'
import { RestBuzzStep } from './RestBuzzStep'
import { useHardwareBack } from './useHardwareBack'
import { STEPS, stepPayload, useOnboardingFlow, type Answers, type FlowState, type QuestionKey } from './useOnboardingFlow'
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

// The questions, driven by the flow reducer. An answer moves on at once and is saved
// behind the step (useSaveOnboarding): a save that fails is told on the question that is up, with Try
// again, and nothing is lost, because finishing keeps every answer on the phone and the store sends
// them with onboarding_done. The route guard flips as they are kept, with no network, so there is
// no navigation here. Starting the workout fills the session first, and the guard then opens the running workout
// instead of Home (app/_layout.tsx).
function OnboardingFlow({ initial, fresh }: { initial: FlowState; fresh: boolean }) {
  const flow = useOnboardingFlow(initial)
  const { save, stop, retry, error: behindError } = useSaveOnboarding()
  const finishOnboarding = useSettingsStore((s) => s.finishOnboarding)
  const settingsUnit = useSettingsStore((s) => s.settings.weight_unit)
  const { t } = useTranslation()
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

  // The page that offers the buzz at the end of a rest is up, holding the choice made on the plan.
  const [buzzFor, setBuzzFor] = useState<{ day: ProgramDay | null } | null>(null)
  // The answers sit on the same spot from one question to the next: the second half of a double tap
  // must not answer a question nobody has read.
  const arrivedAt = useRef(0)
  useEffect(() => {
    arrivedAt.current = Date.now()
  }, [step, listOpen, buzzFor])
  // While an own plan is being made the flow is over: an answer to it now would be lost.
  const bringing = useRef(false)
  const tooSoon = () => bringing.current || Date.now() - arrivedAt.current < DOUBLE_TAP_MS

  // The last question also settles the unit, from the device's region.
  const saveGear = (equipment: readonly string[] | null) => {
    flow.setUnit(deviceUnit())
    save({ ...(equipment && { equipment: [...equipment] }), weight_unit: deviceUnit() })
  }
  const onAnswer = <K extends 'goal' | 'days_per_week' | 'experience'>(key: K) => (value: NonNullable<Answers[K]>) => {
    if (tooSoon()) return
    ownPlan.reset()
    save({ [key]: value })
    flow.answer(key, value)
  }
  const onGoal = onAnswer('goal')
  const onExperience = onAnswer('experience')
  const onDays = onAnswer('days_per_week')
  const onPlace = (place: Place) => {
    if (tooSoon()) return
    if (place !== 'custom') saveGear(PLACE_EQUIPMENT[place])
    flow.answerPlace(place)
  }
  const onListDone = () => {
    if (!flow.canContinue || tooSoon()) return
    saveGear(answers.equipment)
    flow.next()
  }
  const onSkip = () => {
    if (tooSoon()) return
    ownPlan.reset()
    if (step === 'where') saveGear(null)
    flow.skip()
  }

  const onBack = flow.back

  // A session this plan already started is a tap whose answer was lost (the app closed on it): it
  // is not a workout anyone is in, so it is started again or dropped with the choice made now. Any
  // other running workout is kept.
  // Two taps in one frame both get here.
  const finishing = useRef(false)
  const finish = useCallback(
    async (day: ProgramDay | null, opens: Href | null = null) => {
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
        opensAfterOnboarding(opens)
        const kept = await finishOnboarding({
          ...stepPayload('goal', answers),
          // Someone who brings a plan is not walked through each exercise as a new lifter is.
          ...(opens && !answers.experience ? { experience: 'some' as const } : stepPayload('experience', answers)),
          ...stepPayload('days', answers), ...stepPayload('where', answers), weight_unit: unit,
        })
        // A phone that could not keep the answers keeps the draft, to carry on from after a restart.
        if (kept) clearFlow()
      } finally {
        finishing.current = false
      }
    },
    [program, answers, unit, stop, finishOnboarding],
  )

  const asked = STEPS.indexOf('building')
  const ownPlan = useAsyncAction(async () => {
    bringing.current = true
    try {
      // A plan asked for earlier with no clear answer may be there; it is not the one they want.
      if (state.unsettled) {
        await removePlanOf(state.unsettled)
        flow.setUnsettled(null)
      }
      const id = await emptyPlan(t('programs.new.numbered', { n: 1 }))
      await finish(null, `/programs/${id}` as Href)
    } finally {
      bringing.current = false
    }
  }, t('programs.form.createFailed'))
  const openOwnPlan = () => { void ownPlan.run() }

  // The button before this page stands where its own do.
  // Between the plan and the first workout, on a phone that has not been asked: the page that
  // offers the buzz at the end of a rest. It holds the choice made on the plan ("Start" or "Not
  // now") and carries it out whichever way it is answered, so it blocks nothing.
  const [asking, setAsking] = useState(false)
  // The day to start once Android's exact alarms have been explained.
  const [explaining, setExplaining] = useState<{ day: ProgramDay | null } | null>(null)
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
      if (!buzzFor || choosing.current || tooSoon()) return
      choosing.current = true
      try {
        void useRestAlert.getState().setOffer(restAlertOfferAfter('setup', answer))
        if (answer === 'turn_on') {
          setAsking(true)
          // Waited for, so the system's question stands over this page and not over the workout.
          await restAlertPhone.ask()
          if (await restAlertExactDue()) {
            setExplaining(buzzFor)
            return
          }
        }
        await finish(buzzFor.day)
      } finally {
        choosing.current = false
        setAsking(false)
      }
    },
    [buzzFor, finish],
  )

  const explained = () => {
    if (!explaining) return
    setExplaining(null)
    void finish(explaining.day)
  }

  const leavePlan = (day: ProgramDay | null) => { if (!tooSoon()) void choose(day) }

  const changing = state.changing !== null
  const onChangeAnswer = (question: QuestionKey) => {
    if (tooSoon()) return
    // A start whose answer was lost left a session on the plan this may replace.
    const { session, cancelSession } = useWorkoutSession.getState()
    if (session && session.program_id === program?.id) cancelSession()
    flow.change(question)
  }
  const canGoBack = !buzzFor && (listOpen || (state.index < asked && (state.index > 0 || changing)))
  useHardwareBack(canGoBack ? onBack : undefined)

  // The count is the questions, as Welcome names them: building and the plan are none, and say none.
  const frame = { step: state.index < asked && !changing ? state.index + 1 : undefined, total: asked, onBack: canGoBack ? onBack : undefined, onSkip: changing ? undefined : onSkip, error: ownPlan.error || behindError, onRetry: ownPlan.error ? openOwnPlan : retry }

  // A question opened again from the plan has its plates off the bar: the object is back on its card.
  const answered = (i: number) => (changing ? i !== state.index : state.index > i)
  const place = answers.place === 'custom' ? `equipment:${answers.equipment[0]}` : `place:${answers.place}`
  return (
    <OnboardingStage
      step={step}
      listOpen={listOpen}
      fresh={fresh}
      parts={[partFor(answered(0), answers.goal !== null), partFor(answered(1), answers.experience !== null), partFor(answered(2), answers.days_per_week !== null), partFor(answered(3), answers.equipment.length > 0)]}
      origins={[`goal:${answers.goal}`, `experience:${answers.experience}`, `days:${answers.days_per_week}`, place]}
    >
      <>{current()}</>
    </OnboardingStage>
  )

  function current() {
    switch (step) {
      case 'goal':
        return <GoalStep {...frame} goal={answers.goal} onAnswer={onGoal} onOwnPlan={changing ? undefined : { onPress: openOwnPlan, busy: ownPlan.busy }} />
      case 'experience':
        return <ExperienceStep {...frame} experience={answers.experience} onAnswer={onExperience} />
      case 'days':
        return <DaysStep {...frame} days={answers.days_per_week} onAnswer={onDays} />
      case 'where':
        return listOpen ? (
          <EquipmentStep {...frame} equipment={answers.equipment} onToggle={(value) => { if (!tooSoon()) flow.toggleEquipment(value) }} onContinue={onListDone} />
        ) : (
          <WhereStep {...frame} place={answers.place} onAnswer={onPlace} />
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
          return <RestBuzzStep step={frame.step} total={frame.total} busy={asking} onTurnOn={() => void answerBuzz('turn_on')} onNotNow={() => void answerBuzz('not_now')} explaining={explaining !== null} onExplained={explained} />
        }
        return program ? (
          <FirstWorkoutStep
            step={frame.step}
            total={frame.total}
            program={program}
            answers={answers}
            onChangeAnswer={onChangeAnswer}
            onStart={leavePlan}
            onSave={() => leavePlan(null)}
          />
        ) : null
    }
  }
}
