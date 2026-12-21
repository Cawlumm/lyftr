import { nextStartableDay, type Program, type StarterPlanRequest } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import type { Answers } from './useOnboardingFlow'

// What a skipped question stands for. The plan is built from these and the last screen says so.
export const ASSUMED = { goal: 'stay_consistent', days_per_week: 3, experience: 'new' } as const

export function starterRequest(answers: Answers, clientId: string): StarterPlanRequest {
  return {
    client_id: clientId,
    goal: answers.goal ?? ASSUMED.goal,
    days_per_week: answers.days_per_week ?? ASSUMED.days_per_week,
    experience: answers.experience ?? ASSUMED.experience,
    equipment: answers.equipment,
  }
}

/** The server answered and there is no plan to be had from these answers: asking again cannot help. */
export class NoPlanError extends Error {}

const statusOf = (err: unknown): number => (err as { response?: { status?: number } } | null)?.response?.status ?? 0
// A 4xx is the server's own "no": nothing was made. Silence, a 5xx or a proxy's page is not an
// answer, and a plan may exist.
const refused = (err: unknown): boolean => statusOf(err) >= 400 && statusOf(err) < 500

const sameAnswers = (a: StarterPlanRequest, b: StarterPlanRequest): boolean =>
  a.client_id === b.client_id && a.goal === b.goal && a.days_per_week === b.days_per_week && a.experience === b.experience &&
  [...a.equipment].sort().join() === [...b.equipment].sort().join()

// Asks for the plan so that there is only ever one. The server answers a repeated client_id with
// the plan it already made, which is right for a retry and wrong once the answers changed: so
// when an earlier request with other answers may have landed, its plan is fetched and deleted
// before the new one is asked for. `remember` keeps the open request across that and a restart.
export async function buildStarterPlan(
  request: StarterPlanRequest,
  unsettled: StarterPlanRequest | null,
  remember: (request: StarterPlanRequest | null) => void,
): Promise<Program> {
  if (unsettled && !sameAnswers(unsettled, request)) {
    const stale = await client.programAPI.createStarter(unsettled).catch((err) => {
      if (refused(err)) return null
      throw err
    })
    if (stale) {
      await client.programAPI.delete(stale.id).catch((err) => {
        if (statusOf(err) !== 404) throw err
      })
    }
  }
  remember(request)
  try {
    const program = await client.programAPI.createStarter(request)
    if (!nextStartableDay([program])) throw new NoPlanError()
    return program
  } catch (err) {
    if (refused(err)) remember(null)
    throw err
  }
}
