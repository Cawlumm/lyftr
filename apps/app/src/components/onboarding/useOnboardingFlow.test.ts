import { act, renderHook } from '@testing-library/react-native'
import { buildSavePayload, canContinue, EMPTY_ANSWERS, flowReducer, initialFlow, STEPS, useOnboardingFlow, type FlowState } from './useOnboardingFlow'
import type { Program } from '@lyftr/shared'
import { DAYS_OPTIONS, UNIT_OPTIONS, EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_CTA_KEYS, GOAL_OPTIONS } from './options'

const at = (index: number, answers: Partial<FlowState['answers']> = {}): FlowState => ({ index, answers: { ...EMPTY_ANSWERS, ...answers }, clientId: 'cid-1', program: null, touched: [] })
const PROGRAM = { id: 9, name: 'Starter plan', created_at: '', days: [], current_day_index: 0 } as Program
const LAST = STEPS.length - 1

describe('flowReducer', () => {
  it('steps run goal, training, equipment, units, building, plan', () => {
    expect(STEPS).toEqual(['goal', 'training', 'equipment', 'units', 'building', 'plan'])
    expect(initialFlow().index).toBe(0)
  })

  it('next is refused on the goal step until a goal is picked', () => {
    expect(flowReducer(at(0), { type: 'next' }).index).toBe(0)
    expect(flowReducer(at(0, { goal: 'build_muscle' }), { type: 'next' }).index).toBe(1)
  })

  it('later steps continue with no answers', () => {
    expect(flowReducer(at(1), { type: 'next' }).index).toBe(2)
    expect(flowReducer(at(2), { type: 'next' }).index).toBe(3)
    expect(flowReducer(at(3), { type: 'next' }).index).toBe(4)
    expect(flowReducer(at(4), { type: 'next' }).index).toBe(5)
  })

  it('next stops on the last step', () => {
    expect(flowReducer(at(LAST), { type: 'next' }).index).toBe(LAST)
  })

  it('back goes one step and stops at the first', () => {
    expect(flowReducer(at(2), { type: 'back' }).index).toBe(1)
    expect(flowReducer(at(0), { type: 'back' }).index).toBe(0)
  })

  it('back is refused on building and plan: the answers were consumed', () => {
    expect(flowReducer(at(4), { type: 'back' }).index).toBe(4)
    expect(flowReducer(at(LAST), { type: 'back' }).index).toBe(LAST)
    expect(flowReducer(at(3), { type: 'back' }).index).toBe(2)
  })

  it('back keeps what was answered', () => {
    const s = flowReducer(at(1, { goal: 'get_stronger', days_per_week: 4 }), { type: 'back' })
    expect(s.answers).toMatchObject({ goal: 'get_stronger', days_per_week: 4 })
  })

  it('skip needs no answer on any step and moves on', () => {
    expect(flowReducer(at(0), { type: 'skip' }).index).toBe(1)
    expect(flowReducer(at(1), { type: 'skip' }).index).toBe(2)
    expect(flowReducer(at(2), { type: 'skip' }).index).toBe(3)
    expect(flowReducer(at(3), { type: 'skip' }).index).toBe(4)
    expect(flowReducer(at(4), { type: 'skip' }).index).toBe(5)
    expect(flowReducer(at(LAST), { type: 'skip' }).index).toBe(LAST)
  })

  it('skip clears this step\'s answers only', () => {
    const s = flowReducer(at(1, { goal: 'lose_weight', days_per_week: 3, experience: 'new', equipment: ['cable'] }), { type: 'skip' })
    expect(s.answers).toEqual({ goal: 'lose_weight', days_per_week: null, experience: null, equipment: ['cable'], unit: null })
  })

  it('set merges answers', () => {
    const s = flowReducer(at(0), { type: 'set', patch: { goal: 'stay_consistent' } })
    expect(s.answers.goal).toBe('stay_consistent')
  })

  it('toggleEquipment adds, then removes', () => {
    const a = flowReducer(at(2), { type: 'toggleEquipment', value: 'barbell' })
    const b = flowReducer(a, { type: 'toggleEquipment', value: 'cable' })
    expect(b.answers.equipment).toEqual(['barbell', 'cable'])
    expect(flowReducer(b, { type: 'toggleEquipment', value: 'barbell' }).answers.equipment).toEqual(['cable'])
  })

  it('built stores the program once and never replaces it', () => {
    const built = flowReducer(at(4), { type: 'built', program: PROGRAM })
    expect(built.program).toBe(PROGRAM)
    expect(flowReducer(built, { type: 'built', program: { ...PROGRAM, id: 10 } }).program).toBe(PROGRAM)
  })

  it('skipping the building step leaves no program and keeps the client id', () => {
    const s = flowReducer(at(4), { type: 'skip' })
    expect(s).toMatchObject({ index: 5, program: null, clientId: 'cid-1' })
  })

  it('units answers set and are cleared by skip', () => {
    const set = flowReducer(at(3), { type: 'set', patch: { unit: 'kg' } })
    expect(set.answers.unit).toBe('kg')
    expect(flowReducer(set, { type: 'skip' }).answers.unit).toBeNull()
  })

  it('initialFlow makes a client id per session, and keeps the one it is given', () => {
    expect(initialFlow().clientId).toMatch(/^[0-9a-f-]{36}$/)
    expect(initialFlow().clientId).not.toBe(initialFlow().clientId)
    expect(initialFlow({}, 'fixed').clientId).toBe('fixed')
  })

  it('canContinue: only the goal is required', () => {
    expect(canContinue('goal', EMPTY_ANSWERS)).toBe(false)
    expect(canContinue('goal', { ...EMPTY_ANSWERS, goal: 'build_muscle' })).toBe(true)
    for (const s of ['training', 'equipment', 'units', 'building', 'plan'] as const) expect(canContinue(s, EMPTY_ANSWERS)).toBe(true)
  })
})

describe('buildSavePayload', () => {
  it('sends only answered fields', () => {
    expect(buildSavePayload(EMPTY_ANSWERS)).toEqual({})
    expect(buildSavePayload({ goal: 'build_muscle', days_per_week: 3, experience: null, equipment: [], unit: null })).toEqual({ goal: 'build_muscle', days_per_week: 3 })
    expect(buildSavePayload({ ...EMPTY_ANSWERS, unit: 'kg' })).toEqual({ weight_unit: 'kg' })
  })

  it('adds onboarding_done when finishing', () => {
    expect(buildSavePayload(EMPTY_ANSWERS, true)).toEqual({ onboarding_done: true })
    expect(buildSavePayload({ ...EMPTY_ANSWERS, equipment: ['body-only'] }, true)).toEqual({ equipment: ['body-only'], onboarding_done: true })
  })
})

describe('clearing an answer', () => {
  it('an untouched empty list is not sent; a touched one is, so a cleared pick reaches the account', () => {
    expect(buildSavePayload(EMPTY_ANSWERS, false, [])).toEqual({})
    const picked = flowReducer(at(2), { type: 'toggleEquipment', value: 'barbell' })
    const cleared = flowReducer(picked, { type: 'toggleEquipment', value: 'barbell' })
    expect(cleared.answers.equipment).toEqual([])
    expect(buildSavePayload(cleared.answers, false, cleared.touched)).toEqual({ equipment: [] })
  })

  it('skip leaves the account alone: it clears the step locally and no longer counts it as touched', () => {
    const picked = flowReducer(at(2), { type: 'toggleEquipment', value: 'barbell' })
    const skipped = flowReducer(picked, { type: 'skip' })
    expect(skipped.touched).toEqual([])
    expect(buildSavePayload(skipped.answers, false, skipped.touched)).toEqual({})
  })
})

describe('useOnboardingFlow', () => {
  it('drives the flow through the hook', async () => {
    const { result } = await renderHook(() => useOnboardingFlow())
    expect(result.current.step).toBe('goal')
    expect(result.current.canContinue).toBe(false)
    await act(async () => result.current.next())
    expect(result.current.step).toBe('goal')
    await act(async () => result.current.setAnswer('goal', 'get_stronger'))
    expect(result.current.canContinue).toBe(true)
    await act(async () => result.current.next())
    expect(result.current.step).toBe('training')
    expect(result.current.isFirst).toBe(false)
    await act(async () => result.current.skip())
    expect(result.current.step).toBe('equipment')
    await act(async () => result.current.toggleEquipment('barbell'))
    await act(async () => result.current.next())
    expect(result.current.step).toBe('units')
    await act(async () => result.current.setAnswer('unit', 'kg'))
    await act(async () => result.current.next())
    expect(result.current.step).toBe('building')
    const id = result.current.clientId
    await act(async () => result.current.built(PROGRAM))
    await act(async () => result.current.next())
    expect(result.current.isLast).toBe(true)
    expect(result.current.program).toBe(PROGRAM)
    expect(result.current.clientId).toBe(id)
    expect(result.current.total).toBe(6)
    expect(result.current.payload(true)).toEqual({ goal: 'get_stronger', equipment: ['barbell'], weight_unit: 'kg', onboarding_done: true })
    await act(async () => result.current.back())
    expect(result.current.step).toBe('plan')
  })
})

describe('options', () => {
  it('units offer lbs and kg', () => expect(UNIT_OPTIONS.map((o) => o.value)).toEqual(['lbs', 'kg']))
  it('every goal has a CTA key and a distinct value', () => {
    expect(GOAL_OPTIONS.map((o) => o.value).sort()).toEqual(Object.keys(GOAL_CTA_KEYS).sort())
  })
  it('days are 2 to 6', () => expect([...DAYS_OPTIONS]).toEqual([2, 3, 4, 5, 6]))
  it('lists carry labels, and the goal and experience rows carry details', () => {
    for (const o of [...GOAL_OPTIONS, ...EXPERIENCE_OPTIONS]) {
      expect(o.labelKey).toMatch(/^onboarding\./)
      expect(o.detailKey).toMatch(/^onboarding\./)
    }
    expect(EQUIPMENT_CHOICES.length).toBeGreaterThan(5)
    for (const e of EQUIPMENT_CHOICES) expect(e.labelKey).toMatch(/^exercises\.equipment\./)
  })
})
