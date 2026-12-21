import { useRef, useState } from 'react'
import { useAsyncAction, useTranslation, uuidV4, type Program } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import { buildStarterPlan, NoPlanError, starterRequest } from '../onboarding/starterPlan'
import type { Answers } from '../onboarding/useOnboardingFlow'

// Builds the starter plan from the answers the account holds, for someone who has none (the build
// failed at onboarding, or they skipped it). One id for as long as Home is up, so a retry after a
// lost answer returns the plan already made. After a restart the plan itself is in the list.
export function useBuildPlan(onBuilt: (program: Program) => void) {
  const { t } = useTranslation()
  const clientId = useRef(uuidV4())
  // The server answered that these answers make no plan: asking again cannot help.
  const [none, setNone] = useState(false)
  const action = useAsyncAction(async () => {
    const { goal, days_per_week, experience, equipment } = useSettingsStore.getState().settings
    const answers = {
      // The account takes 1 to 7 days; a plan is made for 2 to 6.
      goal: goal || null, days_per_week: days_per_week ? Math.min(6, Math.max(2, days_per_week)) : null, experience: experience || null, place: null, equipment: equipment ?? [],
    } as Answers
    try {
      onBuilt(await buildStarterPlan(starterRequest(answers, clientId.current), null, () => {}))
    } catch (err) {
      if (!(err instanceof NoPlanError)) throw err
      setNone(true)
    }
  }, t('home.build.failed'))
  return { busy: action.busy, error: none ? t('home.build.none') : action.error, none, run: action.run }
}
