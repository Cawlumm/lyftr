import { apiErrorCode, apiErrorMessage, i18n } from '@lyftr/shared'

export interface StarterPlanFailure {
  message: string
}

// What a failed starter plan means, for every screen that asks for one (Home, onboarding). Trying
// again is always worth offering, beside the other ways on: even "no plan fits" passes by itself on a
// new server, which answers that until its exercise catalog has finished loading.
export function starterPlanFailure(err: unknown, fallback: string): StarterPlanFailure {
  if (apiErrorCode(err) !== 'STARTER_UNAVAILABLE') return { message: apiErrorMessage(err, fallback) }
  const phone = (err as { response?: { phone?: boolean } }).response?.phone
  return { message: i18n.t(phone ? 'errors.phone.noPlan' : 'programs.starterUnavailable') }
}
