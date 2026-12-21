import { apiErrorCode, apiErrorMessage, i18n } from '@lyftr/shared'

export interface StarterPlanFailure {
  message: string
  /** The server answered that its exercises make no plan for these answers. */
  noneFits: boolean
}

// What a failed starter plan means, for every screen that asks for one (Home, onboarding). Trying
// again is always worth offering, beside the other ways on: even "no plan fits" passes by itself on a
// new server, which answers that until its exercise catalog has finished loading.
export function starterPlanFailure(err: unknown, fallback: string): StarterPlanFailure {
  const noneFits = apiErrorCode(err) === 'STARTER_UNAVAILABLE'
  return { noneFits, message: noneFits ? i18n.t('programs.starterUnavailable') : apiErrorMessage(err, fallback) }
}
