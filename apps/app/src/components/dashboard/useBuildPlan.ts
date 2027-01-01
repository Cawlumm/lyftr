import { useRef, useState } from 'react'
import { useAsyncAction, useTranslation, uuidV4, type Program } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import { starterPlanFailure } from '../../lib/starterPlanFailure'
import { buildStarterPlan } from '../onboarding/starterPlan'
import { starterRequest } from '../onboarding/starterRequest'
import type { Answers } from '../onboarding/useOnboardingFlow'

// Builds the starter plan from the answers the account holds, for someone who has none (the build
// failed at onboarding, or they skipped it). One id for as long as Home is up, so a retry after a
// lost answer returns the plan already made. After a restart the plan itself is in the list.
export function useBuildPlan(onBuilt: (program: Program) => void) {
  const { t } = useTranslation()
  const clientId = useRef(uuidV4())
  // The failure, not its words, so they follow a language switch.
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const action = useAsyncAction(async () => {
    const { goal, days_per_week, experience, equipment } = useSettingsStore.getState().settings
    const answers = {
      // The account takes 1 to 7 days; a plan is made for 2 to 6.
      goal: goal || null, days_per_week: days_per_week ? Math.min(6, Math.max(2, days_per_week)) : null, experience: experience || null, place: null, equipment: equipment ?? [],
    } as Answers
    setFailure(null)
    try {
      const plan = await buildStarterPlan(starterRequest(answers, clientId.current), null, () => {})
      onBuilt(plan)
    } catch (cause) {
      setFailure({ cause })
      throw cause
    }
  }, t('home.build.failed'))
  return { busy: action.busy, error: failure ? starterPlanFailure(failure.cause, t('home.build.failed')).message : '', run: action.run }
}
