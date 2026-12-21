import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { apiErrorCode, apiErrorMessage, useTranslation, type Program, type StarterPlanRequest } from '@lyftr/shared'
import { useMotion } from '../../lib/useMotion'
import { BuildingCaption } from './BuildingCaption'
import { Arrive } from '../ui/Arrive'
import { useBuildScheduler } from './useBuildScheduler'
import { OnboardingStep } from './OnboardingStep'
import { useStage } from './stage'
import { buildStarterPlan, NoPlanError, starterRequest } from './starterPlan'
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

// Does the real work of onboarding: asks the server to build the starter plan while the barbell,
// already carrying the answers, comes down to full size. The request is never delayed, and a slow
// server only holds the bar where it is. When the plan is in the bar lands as the app icon and the
// step moves on. A failure says so in the title, sends the bar back up out of the way, and offers
// the same request again, a change of answers, or going on without a plan. When the server's answer
// is that no plan fits, asking again is not offered.
export function BuildingStep({ step, total, answers, clientId, unsettled, onUnsettled, program, onBuilt, onDone, onChangeAnswers, onWithoutPlan, busy, error }: Props) {
  const { t } = useTranslation()
  const [failure, setFailure] = useState<{ message: string; final: boolean } | null>(null)
  const { reduced } = useMotion()
  const { snap, markResponse, markFailed, retry } = useBuildScheduler(reduced)
  const building = useStage()?.building
  const mounted = useRef(true)
  const running = useRef(false)
  const finished = useRef(false)
  const latest = useRef({ answers, clientId, unsettled, onUnsettled, onBuilt, onDone, t })
  latest.current = { answers, clientId, unsettled, onUnsettled, onBuilt, onDone, t }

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
      },
      (err) => {
        running.current = false
        if (!mounted.current) return
        const fallback = latest.current.t('onboarding.building.error')
        const none = err instanceof NoPlanError
        setFailure({ message: none ? fallback : apiErrorMessage(err, fallback), final: none || apiErrorCode(err) === 'STARTER_UNAVAILABLE' })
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
  const change = { label: t('onboarding.building.changeAnswers'), onPress: onChangeAnswers, disabled: busy }
  const without = { label: t('onboarding.building.withoutPlan'), onPress: onWithoutPlan, busy }

  return (
    <OnboardingStep
      step={step}
      total={total}
      onBack={back}
      title={t(failed ? 'onboarding.building.failedTitle' : 'onboarding.building.title')}
      subtitle={t(failed ? 'onboarding.building.failedSubtitle' : 'onboarding.building.subtitle')}
      cta={!failed ? undefined : failed.final ? { ...change, arrow: false } : { label: t('common.tryAgain'), onPress: tryAgain, disabled: busy, arrow: false }}
      others={!failed ? undefined : failed.final ? [without] : [change, without]}
      error={failed ? error ?? failed.message : null}
      onWords={failed ? undefined : building?.words}
    >
      {failed ? null : (
        <View style={{ paddingTop: building?.captionGap }}>
          <Arrive at={1}><BuildingCaption text={caption} /></Arrive>
        </View>
      )}
    </OnboardingStep>
  )
}
