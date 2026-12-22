import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { countParams, useTranslation, type Program, type StarterPlanRequest, type Translate } from '@lyftr/shared'
import { useServerStore } from '../../lib/lyftr'
import { starterPlanFailure } from '../../lib/starterPlanFailure'
import { useMotion } from '../../lib/useMotion'
import { BuildingCaption } from './BuildingCaption'
import { Arrive } from '../ui/Arrive'
import { warmExerciseImages } from '../workouts/ExerciseImage'
import { AppText } from '../ui/Typography'
import { GOAL_OPTIONS, type ChoiceOption } from './options'
import { PLACE_OPTIONS } from './places'
import { useBuildScheduler } from './useBuildScheduler'
import { OnboardingStep } from './OnboardingStep'
import { useStage } from './stage'
import { buildStarterPlan, starterRequest } from './starterPlan'
import { useHardwareBack } from './useHardwareBack'
import type { Answers } from './useOnboardingFlow'
import type { StepFrame } from './stepProps'

interface Props extends Pick<StepFrame, 'step' | 'total'> {
  answers: Answers
  clientId: string
  /** An earlier request with no clear answer, which a changed set of answers has to replace. */
  unsettled: StarterPlanRequest | null
  onUnsettled: (request: StarterPlanRequest | null) => void
  /** A plan already built: re-entering the step never asks again. */
  program: Program | null
  onBuilt: (program: Program) => void
  /** Move on to the plan after the program is stored. */
  onDone: () => void
  /** Back to the question before, from a failed build. */
  onChangeAnswers: () => void
  /** Finish onboarding with no plan, from a failed build. */
  onWithoutPlan: () => void
  /** The save behind `onWithoutPlan`. */
  busy: boolean
  error: string | null
}

// The answers in the words they were picked in. A skipped question is left out.
function answersSaid(t: Translate, { goal, days_per_week: days, place }: Answers, short = false): string[] {
  const of = <T extends string>(options: readonly ChoiceOption<T>[], value: T | null) => options.find((o) => o.value === value)?.labelKey
  const goalKey = of(GOAL_OPTIONS, goal)
  const placeKey = place === 'custom' ? 'onboarding.building.ownEquipment' : of(PLACE_OPTIONS, place)
  return [
    goalKey ? (t(goalKey) as string) : '',
    days === null ? '' : (t(short ? 'onboarding.training.days.option' : 'onboarding.building.days', countParams(days)) as string),
    placeKey ? (t(placeKey) as string) : '',
  ].filter(Boolean)
}

// What is safe although the plan is not: the answers, under the bar. Not buttons; the button that
// changes them is below.
function AnswerPills({ said }: { said: string[] }) {
  return (
    <View className="flex-row flex-wrap justify-center gap-2">
      {said.map((s) => (
        <View key={s} className="min-h-9 justify-center rounded-[18px] border border-surface-border bg-surface-raised px-3.5">
          <AppText variant="bodySemibold" className="text-sm">{s}</AppText>
        </View>
      ))}
    </View>
  )
}

// Does the real work of onboarding: asks the server to build the starter plan while the barbell,
// already carrying the answers, comes down to full size, and says the answers back. The request is never delayed, and a slow
// server only holds the bar where it is. When the plan is in the bar lands as the app icon and the
// step moves on. A failure says so in the title, tips the bar over where it hangs with the
// answers it still has under it, and offers the same request again, a change of answers, or going on without a plan. All three, whatever the
// server said: "no plan fits" is also what a new server says while its exercises are still syncing.
export function BuildingStep({ step, total, answers, clientId, unsettled, onUnsettled, program, onBuilt, onDone, onChangeAnswers, onWithoutPlan, busy, error }: Props) {
  const { t } = useTranslation()
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const { reduced } = useMotion()
  const { snap, markResponse, markFailed, retry } = useBuildScheduler(reduced)
  const building = useStage()?.building
  const mounted = useRef(true)
  const running = useRef(false)
  const finished = useRef(false)
  const latest = useRef({ answers, clientId, unsettled, onUnsettled, onBuilt, onDone })
  latest.current = { answers, clientId, unsettled, onUnsettled, onBuilt, onDone }

  const run = useCallback(() => {
    if (running.current) return
    running.current = true
    const now = latest.current
    buildStarterPlan(starterRequest(now.answers, now.clientId), now.unsettled, now.onUnsettled).then(
      (plan) => {
        running.current = false
        if (!mounted.current) return
        latest.current.onBuilt(plan)
        markResponse()
        // The bar's landing is time enough for the first day's photos to arrive.
        warmExerciseImages((plan.days?.[0]?.exercises ?? []).map((e) => e.exercise?.image_url), useServerStore.getState().serverUrl)
      },
      (err) => {
        running.current = false
        if (!mounted.current) return
        setFailure({ cause: err })
        markFailed()
      }
    )
  }, [markResponse, markFailed])

  useEffect(() => {
    mounted.current = true
    if (program) {
      latest.current.onDone()
    } else {
      run()
    }
    return () => {
      mounted.current = false
    }
    // Runs once per entry: a plan in flow state means it was already built.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The stage's own ref is read when the moment comes: it is remade as the words are measured.
  const stage = useRef(building)
  stage.current = building
  useEffect(() => {
    if (snap.phase === 'ready') stage.current?.ready()
    if (snap.phase !== 'done' || finished.current) return
    finished.current = true
    latest.current.onDone()
  }, [snap.phase])
  const errorShown = snap.errorShown && failure !== null
  useEffect(() => {
    stage.current?.failed(errorShown)
    return () => stage.current?.failed(false)
  }, [errorShown])

  const caption = t(snap.caption === 'ready' ? 'onboarding.building.captions.ready' : snap.caption === 'match' ? 'onboarding.building.captions.match' : 'onboarding.building.captions.split')
  const failed = snap.errorShown ? failure : null
  const back = failed && !busy ? onChangeAnswers : undefined
  useHardwareBack(back)
  const tryAgain = () => {
    setFailure(null)
    retry()
    run()
  }

  return (
    <OnboardingStep
      step={step}
      total={total}
      onBack={back}
      title={t(failed ? 'onboarding.building.failedTitle' : 'onboarding.building.title')}
      subtitle={failed ? t('onboarding.building.failedSubtitle') : answersSaid(t, answers).join(' · ') || t('onboarding.building.subtitle')}
      cta={!failed ? undefined : { label: t('common.tryAgain'), onPress: tryAgain, disabled: busy, arrow: false }}
      others={!failed ? undefined : [
        { label: t('onboarding.building.changeAnswers'), onPress: onChangeAnswers, disabled: busy },
        { label: t('onboarding.building.withoutPlan'), onPress: onWithoutPlan, busy },
      ]}
      error={failed ? error ?? starterPlanFailure(failed.cause, t('onboarding.building.error')).message : null}
      onWords={building?.words}
    >
      {failed ? (building?.pills === false ? null : <View key="answers" style={{ paddingTop: building?.captionGap }}><Arrive at={1}><AnswerPills said={answersSaid(t, answers, true)} /></Arrive></View>) : (
        <View key="caption" style={{ paddingTop: building?.captionGap }}>
          <Arrive at={1}><BuildingCaption text={caption} /></Arrive>
        </View>
      )}
    </OnboardingStep>
  )
}
