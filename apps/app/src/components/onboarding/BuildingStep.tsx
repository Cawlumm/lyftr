import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { apiErrorCode, apiErrorMessage, useTranslation, type Program, type StarterPlanRequest } from '@lyftr/shared'
import { useMotion } from '../../lib/useMotion'
import { BuildingBar, BuildingBarSkeleton } from './BuildingBar'
import { BuildingCaption } from './BuildingCaption'
import { useBuildScheduler } from './useBuildScheduler'
import { planFacts } from './planFacts'
import { preloadBuildingLayers } from './preloadArt'
import { OnboardingStep } from './OnboardingStep'
import { buildStarterPlan, NoPlanError, starterRequest } from './starterPlan'
import { useHardwareBack } from './useHardwareBack'
import type { Answers } from './useOnboardingFlow'
import type { StepFrame } from './stepProps'

// The five pictures are fetched one by one on a slow link; the stage waits for them so plates never
// pop in late, but never longer than this.
export const LAYERS_CAP_MS = 2500
function layersReady(): Promise<void> {
  let cap: ReturnType<typeof setTimeout>
  const capped = new Promise<void>((r) => {
    cap = setTimeout(r, LAYERS_CAP_MS)
  })
  return Promise.race([preloadBuildingLayers(), capped]).finally(() => clearTimeout(cap))
}
// Plate beats that can show a fact from the plan.
const FACT_BEATS = 4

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

// Does the real work of onboarding: asks the server to build the starter plan and shows it being
// built, the words under the bar and the bar itself drawn from one beat (useBuildScheduler). The
// request is never delayed. Time carries the bar through its first plates; the small ones wait for
// the answer, so a slow server holds the bar where it is. Once the plan is in, the captions are what
// it really holds. A failure says so in the title and offers the same request again, a change of
// answers, or going on without a plan; the bar keeps its plates and a retry carries on from them.
// When the server's answer is that no plan fits, asking again is not offered.
export function BuildingStep({ step, total, answers, clientId, unsettled, onUnsettled, program, onBuilt, onDone, onChangeAnswers, onWithoutPlan, busy, error }: Props) {
  const { t } = useTranslation()
  const [built, setBuilt] = useState<Program | null>(program)
  const [failure, setFailure] = useState<{ message: string; final: boolean } | null>(null)
  const { reduced } = useMotion()
  const { snap, markLayersReady, markResponse, markFailed, retry } = useBuildScheduler(reduced)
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
        setBuilt(plan)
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
      void layersReady().then(() => {
        if (mounted.current) markLayersReady()
      })
    }
    return () => {
      mounted.current = false
    }
    // Runs once per entry: a plan in flow state means it was already built.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!snap.done || finished.current) return
    finished.current = true
    latest.current.onDone()
  }, [snap.done])

  const facts = useMemo(() => planFacts(built, FACT_BEATS), [built])
  const { kind, factIndex } = snap.caption
  const fact = kind === 'fact' && factIndex !== null ? facts[factIndex] : undefined
  const stageCaption = (k: typeof kind) =>
    k === 'split' ? t('onboarding.building.captions.split') : k === 'match' ? t('onboarding.building.captions.match') : k === 'ready' ? t('onboarding.building.captions.ready') : t('onboarding.building.captions.save')
  const caption = fact
    ? t('onboarding.building.captions.plan', { day: fact.day, exercise: fact.exercise })
    : stageCaption(kind)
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
    >
      <View className="gap-4 pt-2">
        {snap.started ? <BuildingBar beat={snap.beat} /> : <BuildingBarSkeleton />}
        {failed ? null : <BuildingCaption text={snap.started ? caption : t('onboarding.building.captions.split')} />}
      </View>
    </OnboardingStep>
  )
}
