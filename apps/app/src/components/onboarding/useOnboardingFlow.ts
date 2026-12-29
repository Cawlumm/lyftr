import { useMemo, useReducer } from 'react'
import { uuidV4, type Program, type StarterPlanRequest } from '@lyftr/shared'
import type { Days, Experience, Goal, WeightUnit } from './options'
import { PLACE_EQUIPMENT, type Place } from './places'
import { sameRequest, starterRequest } from './starterRequest'

export const STEPS = ['goal', 'experience', 'days', 'where', 'building', 'plan'] as const
export type StepKey = (typeof STEPS)[number]

/** The steps that ask something. */
export type QuestionKey = Exclude<StepKey, 'building' | 'plan'>
export const QUESTIONS: readonly QuestionKey[] = ['goal', 'experience', 'days', 'where']

export interface Answers {
  goal: Goal | null
  days_per_week: Days | null
  experience: Experience | null
  // The card picked on "What can you train with?", and the equipment it stands for (the full list's own
  // picks when it is `custom`). The server only ever gets the equipment.
  place: Place | null
  equipment: string[]
}

export interface FlowState {
  index: number
  answers: Answers
  // The full equipment list is open over "What can you train with?": the same step, one level in.
  listOpen: boolean
  // The unit settled on: from the device's region at the last question, or changed on the last
  // screen. Kept here, so a save that fails cannot put the screen back on the other one.
  unit: WeightUnit | null
  // Names the starter plan request for the whole of onboarding, restarts included, so a retry
  // asks the server for the same program instead of making another.
  clientId: string
  // The last plan request that left and has had no clear answer. The server may hold a plan
  // built from it, so changed answers have to replace that one (see buildStarterPlan).
  unsettled: StarterPlanRequest | null
  // The plan the building step got back; null until built.
  program: Program | null
  // One answer is being changed from the plan page: the answers the plan there was built from. Back
  // returns to them, and a new answer makes the plan anew.
  changing: Answers | null
}

export type FlowAction =
  | { type: 'next' }
  | { type: 'answer'; patch: Partial<Omit<Answers, 'place' | 'equipment'>> }
  | { type: 'back' }
  | { type: 'change'; step: QuestionKey }
  | { type: 'skip' }
  | { type: 'answerPlace'; place: Place }
  | { type: 'unit'; unit: WeightUnit }
  | { type: 'toggleEquipment'; value: string }
  | { type: 'unsettled'; request: StarterPlanRequest | null }
  | { type: 'built'; program: Program }

// The fields each step asks for; skipping a step clears these and nothing else.
const FIELDS: Record<StepKey, readonly (keyof Answers)[]> = {
  goal: ['goal'],
  experience: ['experience'],
  days: ['days_per_week'],
  where: ['place', 'equipment'],
  building: [],
  plan: [],
}

export const EMPTY_ANSWERS: Answers = { goal: null, days_per_week: null, experience: null, place: null, equipment: [] }

export function initialFlow(answers: Partial<Answers> = {}, clientId: string = uuidV4()): FlowState {
  return { index: 0, answers: { ...EMPTY_ANSWERS, ...answers }, listOpen: false, unit: null, clientId, unsettled: null, program: null, changing: null }
}

// An answer is what moves a question on, so only the equipment list, which takes several, and the steps
// that ask nothing have a "next" of their own.
export function canContinue({ index, answers, listOpen }: Pick<FlowState, 'index' | 'answers' | 'listOpen'>): boolean {
  return FIELDS[STEPS[index]].length === 0 || (listOpen && answers.equipment.length > 0)
}

function advance(state: FlowState): FlowState {
  if (state.changing) {
    const was = starterRequest(state.changing, state.clientId)
    const same = sameRequest(was, starterRequest(state.answers, state.clientId))
    const kept = { ...state, listOpen: false, changing: null }
    // The plan there is makes way for the new one: buildStarterPlan removes it first.
    return same ? { ...kept, index: STEPS.indexOf('plan') } : { ...kept, index: STEPS.indexOf('building'), program: null, unsettled: was }
  }
  return state.index >= STEPS.length - 1 ? state : { ...state, index: state.index + 1, listOpen: false }
}

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  const step = STEPS[state.index]
  switch (action.type) {
    case 'next':
      return canContinue(state) ? advance(state) : state
    case 'back':
      if (state.listOpen) return { ...state, listOpen: false }
      if (state.changing) return { ...state, answers: state.changing, changing: null, index: STEPS.indexOf('plan') }
      // Once the plan exists the answers were used: its own page changes them (`change`).
      return state.index === 0 || step === 'plan' || state.program ? state : { ...state, index: state.index - 1 }
    case 'change':
      return step === 'plan' && state.program ? { ...state, index: STEPS.indexOf(action.step), changing: state.answers } : state
    case 'skip': {
      const answers = { ...state.answers }
      for (const f of FIELDS[step]) Object.assign(answers, { [f]: EMPTY_ANSWERS[f] })
      // Skip is "leave this alone": the screen sends no answer for the step, so whatever the
      // account already holds for it stays.
      return advance({ ...state, answers })
    }
    case 'answer':
      return advance({ ...state, answers: { ...state.answers, ...action.patch } })
    case 'answerPlace': {
      if (step !== 'where') return state
      // "Let me choose" keeps what was there, so the full list opens on the preset picked before it.
      if (action.place === 'custom') return { ...state, listOpen: true, answers: { ...state.answers, place: 'custom' } }
      return advance({ ...state, answers: { ...state.answers, place: action.place, equipment: [...PLACE_EQUIPMENT[action.place]] } })
    }
    case 'toggleEquipment': {
      const has = state.answers.equipment.includes(action.value)
      const equipment = has ? state.answers.equipment.filter((v) => v !== action.value) : [...state.answers.equipment, action.value]
      return { ...state, answers: { ...state.answers, equipment } }
    }
    case 'unit':
      return { ...state, unit: action.unit }
    case 'unsettled':
      return { ...state, unsettled: action.request }
    case 'built':
      return state.program ? state : { ...state, program: action.program, unsettled: null }
  }
}

// What a save sends: the answered fields only, so an unanswered question never overwrites what
// the account holds. `onboarding_done` is the flag the server turns into onboarded_at.
export interface SavePayload {
  goal?: Goal
  days_per_week?: number
  experience?: Experience
  equipment?: string[]
  weight_unit?: WeightUnit
  distance_unit?: 'km' | 'mi'
  onboarding_done?: true
}

// What one step saves: its own answered fields and nothing else, so a step never rewrites what
// an earlier one (or the account) already holds. Nothing answered, nothing to send.
export function stepPayload(step: StepKey, answers: Answers): SavePayload {
  const out: SavePayload = {}
  if (step === 'goal' && answers.goal) out.goal = answers.goal
  if (step === 'experience' && answers.experience) out.experience = answers.experience
  if (step === 'days' && answers.days_per_week) out.days_per_week = answers.days_per_week
  if (step === 'where' && answers.equipment.length > 0) out.equipment = answers.equipment
  return out
}

// The state of the flow and its moves. No network here: a screen moves on at once and saves behind it
// (stepPayload, useSaveOnboarding), so a failed save never holds a step up.
export function useOnboardingFlow(initial: FlowState) {
  const [state, dispatch] = useReducer(flowReducer, initial)
  return useMemo(
    () => ({
      state,
      step: STEPS[state.index],
      canContinue: canContinue(state),
      next: () => dispatch({ type: 'next' }),
      back: () => dispatch({ type: 'back' }),
      change: (step: QuestionKey) => dispatch({ type: 'change', step }),
      skip: () => dispatch({ type: 'skip' }),
      answer: <K extends 'goal' | 'days_per_week' | 'experience'>(key: K, value: Answers[K]) => dispatch({ type: 'answer', patch: { [key]: value } }),
      answerPlace: (place: Place) => dispatch({ type: 'answerPlace', place }),
      toggleEquipment: (value: string) => dispatch({ type: 'toggleEquipment', value }),
      setUnit: (unit: WeightUnit) => dispatch({ type: 'unit', unit }),
      setUnsettled: (request: StarterPlanRequest | null) => dispatch({ type: 'unsettled', request }),
      built: (program: Program) => dispatch({ type: 'built', program }),
    }),
    [state],
  )
}
