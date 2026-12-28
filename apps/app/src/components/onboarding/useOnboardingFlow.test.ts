import { act, renderHook } from '@testing-library/react-native'
import type { Program, StarterPlanRequest } from '@lyftr/shared'
import { DAYS_OPTIONS, EQUIPMENT_CHOICES, EXPERIENCE_OPTIONS, GOAL_OPTIONS, objectForEquipment } from './options'
import { PLACE_EQUIPMENT } from './places'
import { canContinue, EMPTY_ANSWERS, flowReducer, initialFlow, stepPayload, STEPS, useOnboardingFlow, type FlowState } from './useOnboardingFlow'

const at = (step: (typeof STEPS)[number], answers: Partial<FlowState['answers']> = {}, more: Partial<FlowState> = {}): FlowState => ({
  ...initialFlow(answers, 'cid-1'),
  index: STEPS.indexOf(step),
  ...more,
})
const stepOf = (s: FlowState) => STEPS[s.index]
const PROGRAM = { id: 9, name: 'Starter plan', created_at: '', days: [], current_day_index: 0 } as Program
const REQUEST = { client_id: 'cid-1', goal: 'build_muscle', days_per_week: 3, experience: 'new', equipment: [] } as StarterPlanRequest

describe('flowReducer', () => {
  it('one page per question, then building and the plan', () => {
    expect(STEPS).toEqual(['goal', 'experience', 'days', 'where', 'building', 'plan'])
    expect(initialFlow().index).toBe(0)
  })

  it('an answer is kept and moves on; without one only Skip does', () => {
    const goal = flowReducer(at('goal'), { type: 'answer', patch: { goal: 'build_muscle' } })
    expect(goal).toMatchObject({ index: STEPS.indexOf('experience'), answers: { goal: 'build_muscle' } })
    expect(stepOf(flowReducer(at('days'), { type: 'answer', patch: { days_per_week: 4 } }))).toBe('where')
    for (const step of ['goal', 'experience', 'days', 'where'] as const) {
      expect(stepOf(flowReducer(at(step, { goal: 'build_muscle', place: 'gym', equipment: ['cable'] }), { type: 'next' }))).toBe(step)
      expect(flowReducer(at(step), { type: 'skip' }).index).toBe(STEPS.indexOf(step) + 1)
    }
    expect(stepOf(flowReducer(at('building'), { type: 'next' }))).toBe('plan')
    expect(stepOf(flowReducer(at('plan'), { type: 'next' }))).toBe('plan')
  })

  it('back goes one step, stops at the first, and is refused once a plan exists', () => {
    expect(stepOf(flowReducer(at('where'), { type: 'back' }))).toBe('days')
    expect(stepOf(flowReducer(at('goal'), { type: 'back' }))).toBe('goal')
    expect(stepOf(flowReducer(at('building'), { type: 'back' }))).toBe('where')
    expect(stepOf(flowReducer(at('building', {}, { program: PROGRAM }), { type: 'back' }))).toBe('building')
    expect(stepOf(flowReducer(at('plan', {}, { program: PROGRAM }), { type: 'back' }))).toBe('plan')
  })

  it('back keeps what was answered; skip clears its own step only', () => {
    const answered = { goal: 'get_stronger', days_per_week: 4, experience: 'some', place: 'dumbbells', equipment: ['body-only', 'dumbbell'] } as const
    const full = at('where', { ...answered, equipment: [...answered.equipment] })
    expect(flowReducer(full, { type: 'back' }).answers).toEqual(full.answers)
    const skipped = flowReducer(full, { type: 'skip' })
    expect(stepOf(skipped)).toBe('building')
    expect(skipped.answers).toEqual({ ...full.answers, place: null, equipment: [] })
  })

  it('a preset sets its equipment and moves on, and another replaces it', () => {
    const gym = flowReducer(at('where'), { type: 'answerPlace', place: 'gym' })
    expect(gym).toMatchObject({ index: STEPS.indexOf('building'), answers: { place: 'gym', equipment: PLACE_EQUIPMENT.gym } })
    const back = flowReducer(gym, { type: 'back' })
    expect(flowReducer(back, { type: 'answerPlace', place: 'none' }).answers.equipment).toEqual(['body-only'])
  })

  it('"Let me choose" opens the list on what was picked before, inside the same step', () => {
    let s = at('where', { place: 'dumbbells', equipment: [...PLACE_EQUIPMENT.dumbbells] })
    s = flowReducer(s, { type: 'answerPlace', place: 'custom' })
    expect(s).toMatchObject({ listOpen: true, index: STEPS.indexOf('where') })
    s = flowReducer(s, { type: 'toggleEquipment', value: 'kettlebells' })
    expect(s.answers.equipment).toEqual(['body-only', 'dumbbell', 'kettlebells'])
    const back = flowReducer(s, { type: 'back' })
    expect(back).toMatchObject({ listOpen: false, index: STEPS.indexOf('where'), answers: { place: 'custom', equipment: s.answers.equipment } })
    expect(flowReducer(s, { type: 'next' })).toMatchObject({ listOpen: false, index: STEPS.indexOf('building') })
  })

  it('the list needs one tick to go on', () => {
    const open = at('where', { place: 'custom' }, { listOpen: true })
    expect(canContinue(open)).toBe(false)
    expect(canContinue(flowReducer(open, { type: 'toggleEquipment', value: 'bands' }))).toBe(true)
  })

  it('built stores the program once and settles the open request', () => {
    const waiting = flowReducer(at('building'), { type: 'unsettled', request: REQUEST })
    expect(waiting.unsettled).toBe(REQUEST)
    const built = flowReducer(waiting, { type: 'built', program: PROGRAM })
    expect(built).toMatchObject({ program: PROGRAM, unsettled: null })
    expect(flowReducer(built, { type: 'built', program: { ...PROGRAM, id: 10 } }).program).toBe(PROGRAM)
  })

  it('an answer changed from the plan: the same one keeps it, another replaces it, Back forgets it', () => {
    const plan = at('plan', { goal: 'build_muscle', days_per_week: 3 }, { program: PROGRAM })
    const days = flowReducer(plan, { type: 'change', step: 'days' })
    expect(days).toMatchObject({ index: STEPS.indexOf('days'), changing: plan.answers })
    expect(flowReducer(days, { type: 'answer', patch: { days_per_week: 3 } })).toEqual(plan)
    const other = flowReducer(days, { type: 'answer', patch: { days_per_week: 5 } })
    expect(other).toMatchObject({ index: STEPS.indexOf('building'), program: null, changing: null, answers: { days_per_week: 5 }, unsettled: { client_id: 'cid-1', days_per_week: 3 } })
    let list = flowReducer(flowReducer(plan, { type: 'change', step: 'where' }), { type: 'answerPlace', place: 'custom' })
    list = flowReducer(list, { type: 'toggleEquipment', value: 'bands' })
    expect(flowReducer(flowReducer(list, { type: 'back' }), { type: 'back' })).toEqual(plan)
    // Only from the plan.
    expect(flowReducer(at('days'), { type: 'change', step: 'goal' })).toEqual(at('days'))
  })

  it('initialFlow makes a client id per flow, and keeps the one it is given', () => {
    expect(initialFlow().clientId).toMatch(/^[0-9a-f-]{36}$/)
    expect(initialFlow().clientId).not.toBe(initialFlow().clientId)
    expect(initialFlow({}, 'fixed').clientId).toBe('fixed')
  })
})

describe('stepPayload', () => {
  const answers = { goal: 'build_muscle', days_per_week: 3, experience: null, place: 'none', equipment: ['body-only'] } as FlowState['answers']
  it('sends the answered fields of its own step only, and never the place', () => {
    expect(stepPayload('goal', answers)).toEqual({ goal: 'build_muscle' })
    expect(stepPayload('experience', answers)).toEqual({})
    expect(stepPayload('days', answers)).toEqual({ days_per_week: 3 })
    expect(stepPayload('where', answers)).toEqual({ equipment: ['body-only'] })
    expect(stepPayload('plan', answers)).toEqual({})
    expect(stepPayload('where', EMPTY_ANSWERS)).toEqual({})
  })
})

describe('useOnboardingFlow', () => {
  it('drives the flow through the hook and keeps one client id', async () => {
    const { result } = await renderHook(() => useOnboardingFlow(initialFlow({}, 'cid-1')))
    expect(result.current.canContinue).toBe(false)
    await act(async () => result.current.answer('goal', 'get_stronger'))
    expect(result.current.step).toBe('experience')
    await act(async () => result.current.skip())
    await act(async () => result.current.answer('days_per_week', 4))
    await act(async () => result.current.answerPlace('gym'))
    expect(result.current.step).toBe('building')
    await act(async () => result.current.built(PROGRAM))
    await act(async () => result.current.next())
    expect(result.current.step).toBe('plan')
    expect(result.current.state).toMatchObject({ clientId: 'cid-1', program: PROGRAM })
  })
})

describe('options', () => {
  it('the goals are the four the server knows', () => {
    expect(GOAL_OPTIONS.map((o) => o.value).sort()).toEqual(['build_muscle', 'get_stronger', 'lose_weight', 'stay_consistent'])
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
  it('an exercise draws its equipment, and "none" draws the bodyweight one', () => {
    expect(objectForEquipment('cable')).toBe('cable')
    expect(objectForEquipment('none')).toBe(objectForEquipment('body-only'))
    expect(objectForEquipment(undefined)).toBe('bodyweight')
    expect(objectForEquipment('something new')).toBe('dumbbell')
  })
})
