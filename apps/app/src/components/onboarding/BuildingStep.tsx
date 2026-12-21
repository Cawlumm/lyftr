import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { apiErrorMessage, useTranslation, type Program, type StarterPlanRequest } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { useTheme } from '../../theme/useTheme'
import { useMotion } from '../../lib/useMotion'
import { BuildingBar, BuildingBarSkeleton, LIFT_MS, SETTLE_MS } from './BuildingBar'
import { preloadBuildingLayers } from './preloadArt'
import { Check } from '../ui/icons'
import { AppText } from '../ui/Typography'
import { OnboardingStep } from './OnboardingStep'
import type { BuildPhase } from './buildingStage'
import type { Answers } from './useOnboardingFlow'
import type { StepFrame } from './stepProps'

// The building screen is not allowed to flash: whatever the server's speed, it stays this long,
// and the last line (saving) is held at least SAVE_MS so it can be read.
export const MIN_BUILD_MS = 1200
const SAVE_MS = 400
// Each earlier line is shown at least this long, inside the floor above, so the bare bar and the
// large plates are seen even when the server answers at once. The request itself is never delayed.
export const STAGE_MS = 320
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
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type Phase = BuildPhase
const LINES = [
  { phase: 'split', key: 'onboarding.building.steps.split' },
  { phase: 'match', key: 'onboarding.building.steps.match' },
  { phase: 'save', key: 'onboarding.building.steps.save' },
] as const
const ORDER: Phase[] = ['split', 'match', 'save', 'done']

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

function Line({ label, state }: { label: string; state: 'done' | 'active' | 'todo' }) {
  const { colors, accent } = useTheme()
  return (
    <View className="min-h-[44px] flex-row items-center gap-3" accessibilityState={{ busy: state === 'active' }}>
      <View
        className="h-6 w-6 items-center justify-center rounded-full"
        style={{ backgroundColor: state === 'done' ? accent : 'transparent', borderWidth: state === 'done' ? 0 : 2, borderColor: state === 'active' ? accent : colors.txMuted }}
      >
        {state === 'done' ? <Check size={14} color={colors.txInverse} strokeWidth={3.2} /> : null}
      </View>
      <AppText variant="body" color={state === 'todo' ? 'secondary' : 'primary'} accessibilityLiveRegion={state === 'active' ? 'polite' : 'none'}>{label}</AppText>
    </View>
  )
}

// Does the real work of onboarding: asks the server to build the starter plan and says so as it
// happens. The lines follow the request (split on send, match after a short beat while it is out, save on
// the answer); nothing here is a timer pretending to be progress except the floor that keeps a fast
// answer readable. A failure stays on this step with Try again (same client_id, so a request the
// server did finish comes back instead of being built twice) and a way past it.
export function BuildingStep({ step, total, answers, clientId, program, onBuilt, onSkip, onDone }: Props) {
  const { t } = useTranslation()
  const [phase, setPhase] = useState<Phase>(program ? 'done' : 'split')
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const { reduced } = useMotion()
  const mounted = useRef(true)
  const running = useRef(false)
  const latest = useRef({ answers, clientId, onBuilt, onDone, t, reduced })
  latest.current = { answers, clientId, onBuilt, onDone, t, reduced }

  const run = useCallback(async () => {
    if (running.current) return
    running.current = true
    setError(null)
    setPhase('split')
    const call = client.programAPI.createStarter(starterRequest(latest.current.answers, latest.current.clientId))
    call.catch(() => {})
    try {
      await layersReady()
      if (!mounted.current) return
      setReady(true)
      const started = Date.now()
      await sleep(STAGE_MS)
      if (!mounted.current) return
      setPhase('match')
      const matchedAt = Date.now()
      const built = await call
      if (!mounted.current) return
      const shown = Date.now() - matchedAt
      if (shown < STAGE_MS) {
        await sleep(STAGE_MS - shown)
        if (!mounted.current) return
      }
      setPhase('save')
      latest.current.onBuilt(built)
      const wait = Math.max(SAVE_MS, MIN_BUILD_MS - (Date.now() - started))
      await sleep(wait)
      if (!mounted.current) return
      setPhase('done')
      // The loaded bar's lift is the last beat; leaving waits for it unless motion is reduced.
      if (!latest.current.reduced) {
        await sleep(LIFT_MS + SETTLE_MS)
        if (!mounted.current) return
      }
      latest.current.onDone()
    } catch (err) {
      if (mounted.current) setError(apiErrorMessage(err, latest.current.t('onboarding.building.error')))
    } finally {
      running.current = false
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    if (program) latest.current.onDone()
    else void run()
    return () => {
      mounted.current = false
    }
    // Runs once per entry: a plan in flow state means it was already built.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reached = ORDER.indexOf(phase)
  type LineState = 'done' | 'active' | 'todo'
  // A failed request leaves the line it stopped on unfinished, not spinning.
  const stateOf = (i: number): LineState => (i < reached ? 'done' : i === reached && !error ? 'active' : 'todo')

  return (
    <OnboardingStep
      step={step}
      total={total}
      title={t('onboarding.building.title')}
      subtitle={t('onboarding.building.subtitle')}
      error={error}
      onRetry={() => void run()}
      escape={error ? { label: t('onboarding.building.skip'), onPress: onSkip } : undefined}
    >
      <View className="gap-6 pt-2">
        {ready ? <BuildingBar phase={phase} /> : <BuildingBarSkeleton />}
        <View className="gap-1">
          {LINES.map((l, i) => (
            <Line key={l.phase} label={t(l.key)} state={stateOf(i)} />
          ))}
        </View>
      </View>
    </OnboardingStep>
  )
}
