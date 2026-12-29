jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
import type { Program, UserSettings } from '@lyftr/shared'
import { storage } from '../../lib/storage'
import { clearFlow, loadFlow, saveFlow } from './onboardingDraft'
import { initialFlow, STEPS, type FlowState } from './useOnboardingFlow'

const ME = { user_id: 1, server_url: 'https://a' }
const SETTINGS = { goal: '', days_per_week: 0, experience: '', equipment: [] } as unknown as UserSettings
const PROGRAM = { id: 4, days: [], current_day_index: 0 } as unknown as Program
const settle = () => new Promise((r) => setImmediate(r))
const state = (more: Partial<FlowState> = {}): FlowState => ({
  ...initialFlow({ goal: 'lose_weight', days_per_week: 5, experience: 'some', place: 'custom', equipment: ['bands'] }, 'cid'),
  index: STEPS.indexOf('where'),
  ...more,
})

beforeEach(async () => {
  clearFlow()
  await settle()
})

describe('onboarding draft', () => {
  it('comes back as it was left: step, answers, open list, request id and open request', async () => {
    const left = state({ listOpen: true, unsettled: { client_id: 'cid', goal: 'lose_weight', days_per_week: 5, experience: 'some', equipment: ['bands'] } })
    saveFlow(ME, left)
    await settle()
    expect(await loadFlow(ME, SETTINGS)).toEqual({ flow: left, fresh: false })
  })

  it('the last step comes back with its plan; without one the same plan is asked for again', async () => {
    saveFlow(ME, state({ index: STEPS.indexOf('plan'), program: PROGRAM }))
    await settle()
    expect((await loadFlow(ME, SETTINGS)).flow).toMatchObject({ index: STEPS.indexOf('plan'), program: PROGRAM })
    saveFlow(ME, state({ index: STEPS.indexOf('plan') }))
    await settle()
    expect((await loadFlow(ME, SETTINGS)).flow).toMatchObject({ index: STEPS.indexOf('building'), clientId: 'cid' })
  })

  it('belongs to one account on one server, and is gone once cleared', async () => {
    saveFlow(ME, state())
    await settle()
    expect((await loadFlow({ ...ME, user_id: 2 }, SETTINGS)).flow.clientId).not.toBe('cid')
    expect((await loadFlow({ ...ME, server_url: 'https://b' }, SETTINGS)).flow.clientId).not.toBe('cid')
    clearFlow()
    await settle()
    expect((await loadFlow(ME, SETTINGS)).flow).toMatchObject({ index: 0, answers: { goal: null } })
  })

  it('with no draft it opens on the first step with what the account answered', async () => {
    const { flow, fresh } = await loadFlow(ME, { ...SETTINGS, goal: 'build_muscle', days_per_week: 7, experience: 'new', equipment: ['dumbbell', 'body-only'] } as UserSettings)
    expect(fresh).toBe(true)
    expect(flow.index).toBe(0)
    expect(flow.answers).toEqual({ goal: 'build_muscle', days_per_week: null, experience: 'new', place: 'dumbbells', equipment: ['dumbbell', 'body-only'] })
  })

  it('equipment no longer offered is left out, and a list of nothing else is not an answer', async () => {
    const saved = (equipment: string[]) => ({ ...SETTINGS, equipment }) as UserSettings
    expect((await loadFlow(ME, saved(['body-only', 'dumbbell', 'foam-roll']))).flow.answers).toMatchObject({ place: 'dumbbells', equipment: ['body-only', 'dumbbell'] })
    expect((await loadFlow(ME, saved(['other']))).flow.answers).toMatchObject({ place: null, equipment: [] })
  })

  it('a draft from before steps had names starts at the first question with its answers, or shows its plan', async () => {
    const { index: _index, ...rest } = state()
    const old = (more: object) => storage.set('lyftr_onboarding_draft', JSON.stringify({ ...rest, index: 1, owner: ME, ...more }))
    await old({})
    expect((await loadFlow(ME, SETTINGS)).flow).toMatchObject({ index: 0, clientId: 'cid', answers: { goal: 'lose_weight', days_per_week: 5 } })
    await old({ index: 4, program: PROGRAM })
    expect((await loadFlow(ME, SETTINGS)).flow).toMatchObject({ index: STEPS.indexOf('plan'), program: PROGRAM })
  })

  it.each(['{', '[]', '{"owner":{"user_id":1,"server_url":"https://a"}}'])('an unreadable draft (%s) starts clean', async (raw) => {
    await storage.set('lyftr_onboarding_draft', raw)
    expect((await loadFlow(ME, SETTINGS)).flow).toMatchObject({ index: 0, program: null })
  })
})
