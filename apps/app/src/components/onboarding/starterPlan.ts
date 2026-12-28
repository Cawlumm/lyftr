import type { Program, StarterPlanRequest } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { sameRequest } from './starterRequest'

const statusOf = (err: unknown): number => (err as { response?: { status?: number } } | null)?.response?.status ?? 0
// A 4xx is the server's own "no": nothing was made. Silence, a 5xx or a proxy's page is not an
// answer, and a plan may exist.
const refused = (err: unknown): boolean => statusOf(err) >= 400 && statusOf(err) < 500

/** Removes the plan a request made, or may have made: asked for again under its id, then deleted. */
export async function removePlanOf(request: StarterPlanRequest): Promise<void> {
  const stale = await client.programAPI.createStarter(request).catch((err) => {
    if (refused(err)) return null
    throw err
  })
  if (!stale) return
  await client.programAPI.delete(stale.id).catch((err) => {
    if (statusOf(err) !== 404) throw err
  })
}

// Asks for the plan so that there is only ever one. The server answers a repeated client_id with
// the plan it already made, which is right for a retry and wrong once the answers changed: so
// when an earlier request with other answers may have landed, its plan is fetched and deleted
// before the new one is asked for. `remember` keeps the open request across that and a restart.
export async function buildStarterPlan(
  request: StarterPlanRequest,
  unsettled: StarterPlanRequest | null,
  remember: (request: StarterPlanRequest | null) => void,
): Promise<Program> {
  if (unsettled && !sameRequest(unsettled, request)) await removePlanOf(unsettled)
  remember(request)
  try {
    return await client.programAPI.createStarter(request)
  } catch (err) {
    if (refused(err)) remember(null)
    throw err
  }
}
