import { uuidV4, type Program, type StarterPlanRequest } from '@lyftr/shared'
import { storage } from '../../lib/storage'
import { buildStarterPlan } from '../onboarding/starterPlan'

// The request that left and has had no clear answer, kept on the phone: asked again, under the same
// client_id, the server answers with the plan it already made rather than a second one.
const KEY = 'lyftr_new_starter'

type Answers = Pick<StarterPlanRequest, 'goal' | 'days_per_week' | 'experience' | 'equipment'>

export async function makeStarter(owner: string, answers: Answers): Promise<Program> {
  let unsettled: StarterPlanRequest | null = null
  try {
    const kept = JSON.parse((await storage.get(KEY)) ?? 'null') as { owner: string; request: StarterPlanRequest } | null
    if (kept?.owner === owner) unsettled = kept.request
  } catch {
    // An unreadable note is no note.
  }
  const request = { ...answers, client_id: unsettled?.client_id ?? uuidV4() }
  let keep: StarterPlanRequest | null = unsettled
  const note = () => (keep ? storage.set(KEY, JSON.stringify({ owner, request: keep })) : storage.remove(KEY))
  try {
    const program = await buildStarterPlan(request, unsettled, (next) => { keep = next; void note() })
    keep = null
    return program
  } finally {
    await note()
  }
}
