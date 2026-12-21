import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { apiErrorMessage, useTranslation, type Program, type StarterPlanRequest } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { useMotion } from '../../lib/useMotion'
import { BuildingBar, BuildingBarSkeleton } from './BuildingBar'
import { BuildingCaption } from './BuildingCaption'
import { useBuildScheduler } from './useBuildScheduler'
import { planFacts } from './planFacts'
import { preloadBuildingLayers } from './preloadArt'
import { OnboardingStep } from './OnboardingStep'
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

// A question that was skipped is sent as the plain choice, so the plan still builds.
export function starterRequest(answers: Answers, clientId: string): StarterPlanRequest {
  return {
    client_id: clientId,
    goal: answers.goal ?? 'stay_consistent',
    days_per_week: answers.days_per_week ?? 3,
    experience: answers.experience ?? 'new',
    equipment: answers.equipment,
  }
}

interface Props extends Pick<StepFrame, 'step' | 'total'> {
  answers: Answers
  clientId: string
  /** A plan already built this session: re-entering the step never asks again. */
  program: Program | null
  onBuilt: (program: Program) => void
  /** Carry on to the plan with no program (the escape on failure). */
  onSkip: () => void
  /** Move on to the plan after the program is stored. */
  onDone: () => void
}

// Does the real work of onboarding: asks the server to build the starter plan and shows it being
// built, the words under the bar and the bar itself drawn from one beat (useBuildScheduler). The
// request is never delayed. Time carries the bar through its first plates; the small ones wait for
// the answer, so a slow server holds the bar where it is. Once the plan is in, the captions are what
// it really holds. A failure stays on this step with Try again (same client_id, so a request the
// server did finish comes back instead of being built twice) and a way past it; the bar keeps its
// plates and a retry carries on from them.
export function BuildingStep({ step, total, answers, clientId, program, onBuilt, onSkip, onDone }: Props) {
  const { t } = useTranslation()
  const [built, setBuilt] = useState<Program | null>(program)
  const [failure, setFailure] = useState<string | null>(null)
  const { reduced } = useMotion()
  const { snap, markLayersReady, markResponse, markFailed, retry } = useBuildScheduler(reduced)
  const mounted = useRef(true)
  const running = useRef(false)
  const finished = useRef(false)
  const latest = useRef({ answers, clientId, onBuilt, onDone, t })
  latest.current = { answers, clientId, onBuilt, onDone, t }

  const run = useCallback(() => {
    if (running.current) return
    running.current = true
    const call = client.programAPI.createStarter(starterRequest(latest.current.answers, latest.current.clientId))
    call.then(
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
        setFailure(apiErrorMessage(err, latest.current.t('onboarding.building.error')))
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
  const error = snap.errorShown ? failure : null

  return (
    <OnboardingStep
      step={step}
      total={total}
      title={t('onboarding.building.title')}
      subtitle={t('onboarding.building.subtitle')}
      error={error}
      onRetry={() => {
        setFailure(null)
        retry()
        run()
      }}
      escape={error ? { label: t('onboarding.building.skip'), onPress: onSkip } : undefined}
    >
      <View className="gap-4 pt-2">
        {snap.started ? <BuildingBar beat={snap.beat} /> : <BuildingBarSkeleton />}
        <BuildingCaption text={snap.started ? caption : t('onboarding.building.captions.split')} />
      </View>
    </OnboardingStep>
  )
}
