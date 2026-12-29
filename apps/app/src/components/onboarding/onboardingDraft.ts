import { uuidV4, type Program, type SessionOwner, type StarterPlanRequest, type UserSettings } from '@lyftr/shared'
import { storage } from '../../lib/storage'
import { DAYS_OPTIONS, EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS } from './options'
import { PLACE_OPTIONS, placeOf } from './places'
import { initialFlow, STEPS, type Answers, type FlowState, type StepKey } from './useOnboardingFlow'

// Where someone is in onboarding, kept on the device so a reload (or the app being closed in the
// background) carries on from the same step with the same answers and the same plan request. It
// names its account and server: another person signing in on this device starts clean.
const KEY = 'lyftr_onboarding_draft'

// The step is kept by name: a number means another page once the steps have changed.
interface Draft extends Omit<FlowState, 'index'> {
  owner: SessionOwner
  step: StepKey
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const pick = <T>(options: readonly { value: T }[], v: unknown): T | null => options.find((o) => o.value === v)?.value ?? null

// Only values the screens can show come back, from the device or the account: an answer this
// version does not know reads as not answered.
function readAnswers(raw: Record<string, unknown>): Answers {
  const known = new Set(EQUIPMENT_CHOICES.map((o) => o.value))
  const equipment = Array.isArray(raw.equipment) ? raw.equipment.filter((e): e is string => known.has(e)) : []
  return {
    goal: pick(GOAL_OPTIONS, raw.goal),
    days_per_week: DAYS_OPTIONS.find((d) => d === raw.days_per_week) ?? null,
    experience: pick(EXPERIENCE_OPTIONS, raw.experience),
    place: pick(PLACE_OPTIONS, raw.place) ?? placeOf(equipment),
    equipment,
  }
}

function parseDraft(raw: string | null, owner: SessionOwner): FlowState | null {
  if (!raw) return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(v) || !isRecord(v.owner) || !isRecord(v.answers) || typeof v.clientId !== 'string') return null
  if (v.owner.user_id !== owner.user_id || v.owner.server_url !== owner.server_url) return null
  const program = isRecord(v.program) && Array.isArray(v.program.days) ? (v.program as unknown as Program) : null
  // A step this version does not have (or a draft from before steps had names) starts at the first
  // question, with the answers it holds still picked. A plan already made is shown.
  const known = STEPS.indexOf(v.step as StepKey)
  const changing = program && isRecord(v.changing) ? readAnswers(v.changing) : null
  // With a plan there is, a question is only up while its answer is being changed.
  const index = program && !changing ? STEPS.indexOf('plan') : Math.max(known, 0)
  return {
    // The last step only exists with its plan; without one it is asked for again, under the same id.
    index: STEPS[index] === 'plan' && !program ? STEPS.indexOf('building') : index,
    answers: readAnswers(v.answers),
    listOpen: v.listOpen === true && STEPS[index] === 'where',
    unit: v.unit === 'kg' || v.unit === 'lbs' ? v.unit : null,
    clientId: v.clientId,
    unsettled: isRecord(v.unsettled) ? (v.unsettled as unknown as StarterPlanRequest) : null,
    program,
    changing,
  }
}

// Where to open: this account's draft, or the first step with whatever the account already
// answered. `fresh` is the second: onboarding is beginning, not carrying on.
export async function loadFlow(owner: SessionOwner | null, settings: UserSettings): Promise<{ flow: FlowState; fresh: boolean }> {
  const begin = () => ({ flow: initialFlow(readAnswers(settings as unknown as Record<string, unknown>), uuidV4()), fresh: true })
  if (!owner) return begin()
  try {
    const draft = parseDraft(await storage.get(KEY), owner)
    return draft ? { flow: draft, fresh: false } : begin()
  } catch {
    return begin()
  }
}

// A device that cannot store the draft still finishes onboarding; it only starts over on a reload.
export function saveFlow(owner: SessionOwner | null, state: FlowState): void {
  if (!owner) return
  const { index, ...rest } = state
  const draft: Draft = { ...rest, step: STEPS[index], owner }
  storage.set(KEY, JSON.stringify(draft)).catch(() => {})
}

export function clearFlow(): void {
  storage.remove(KEY).catch(() => {})
}
