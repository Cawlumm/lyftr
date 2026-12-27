import { useMemo, useReducer } from 'react'
import { uuidV4, type Program, type StarterPlanRequest } from '@lyftr/shared'
import type { Days, Experience, Goal, WeightUnit } from './options'
import { PLACE_EQUIPMENT, type Place } from './places'

export const STEPS = ['goal', 'training', 'where', 'building', 'plan'] as const
export type StepKey = (typeof STEPS)[number]

export interface Answers {
  goal: Goal | null
  days_per_week: Days | null
  experience: Experience | null
  // The row picked on "Where do you train?", and the equipment it stands for (the full list's own
  // picks when it is `custom`). The server only ever gets the equipment.
  place: Place | null
  equipment: string[]
}

export interface FlowState {
  index: number
  answers: Answers
  // The full equipment list is open over "Where do you train?": the same step, one level in.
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
}

export type FlowAction =
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'skip' }
  | { type: 'set'; patch: Partial<Omit<Answers, 'place' | 'equipment'>> }
  | { type: 'setPlace'; place: Place }
  | { type: 'openList' }
  | { type: 'unit'; unit: WeightUnit }
  | { type: 'toggleEquipment'; value: string }
  | { type: 'unsettled'; request: StarterPlanRequest | null }
  | { type: 'built'; program: Program }

// The fields each step asks for; skipping a step clears these and nothing else.
const FIELDS: Record<StepKey, readonly (keyof Answers)[]> = {
  goal: ['goal'],
  training: ['days_per_week', 'experience'],
  where: ['place', 'equipment'],
  building: [],
  plan: [],
}

export const EMPTY_ANSWERS: Answers = { goal: null, days_per_week: null, experience: null, place: null, equipment: [] }

export function initialFlow(answers: Partial<Answers> = {}, clientId: string = uuidV4()): FlowState {
  return { index: 0, answers: { ...EMPTY_ANSWERS, ...answers }, listOpen: false, unit: null, clientId, unsettled: null, program: null }
}

// The goal and the place need a pick (or Skip) before moving on, because the plan is built from
// them; days and experience can be left alone.
export function canContinue({ index, answers, listOpen }: Pick<FlowState, 'index' | 'answers' | 'listOpen'>): boolean {
  switch (STEPS[index]) {
    case 'goal':
      return answers.goal !== null
    case 'where':
      return listOpen ? answers.equipment.length > 0 : answers.place !== null
    default:
      return true
  }
}

function advance(state: FlowState): FlowState {
  return state.index >= STEPS.length - 1 ? state : { ...state, index: state.index + 1, listOpen: false }
}

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  const step = STEPS[state.index]
  switch (action.type) {
    case 'next':
      return canContinue(state) ? advance(state) : state
    case 'back':
      if (state.listOpen) return { ...state, listOpen: false }
      // Once the plan exists the answers were used: changing them would leave a second plan behind.
      return state.index === 0 || step === 'plan' || state.program ? state : { ...state, index: state.index - 1 }
    case 'skip': {
      const answers = { ...state.answers }
      for (const f of FIELDS[step]) Object.assign(answers, { [f]: EMPTY_ANSWERS[f] })
      // Skip is "leave this alone": the screen sends no answer for the step, so whatever the
      // account already holds for it stays.
      return advance({ ...state, answers })
    }
    case 'set':
      return { ...state, answers: { ...state.answers, ...action.patch } }
    case 'setPlace': {
      // "Let me choose" keeps what was there, so the full list opens on the preset picked before it.
      const equipment = action.place === 'custom' ? state.answers.equipment : [...PLACE_EQUIPMENT[action.place]]
      return { ...state, answers: { ...state.answers, place: action.place, equipment } }
    }
    case 'openList':
      return step === 'where' ? { ...state, listOpen: true } : state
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
  onboarding_done?: true
}

// What one step saves: its own answered fields and nothing else, so a step never rewrites what
// an earlier one (or the account) already holds. Nothing answered, nothing to send.
export function stepPayload(step: StepKey, answers: Answers): SavePayload {
  const out: SavePayload = {}
  if (step === 'goal' && answers.goal) out.goal = answers.goal
  if (step === 'training' && answers.days_per_week) out.days_per_week = answers.days_per_week
  if (step === 'training' && answers.experience) out.experience = answers.experience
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
      skip: () => dispatch({ type: 'skip' }),
      setAnswer: <K extends 'goal' | 'days_per_week' | 'experience'>(key: K, value: Answers[K]) => dispatch({ type: 'set', patch: { [key]: value } }),
      setPlace: (place: Place) => dispatch({ type: 'setPlace', place }),
      openList: () => dispatch({ type: 'openList' }),
      toggleEquipment: (value: string) => dispatch({ type: 'toggleEquipment', value }),
      setUnit: (unit: WeightUnit) => dispatch({ type: 'unit', unit }),
      setUnsettled: (request: StarterPlanRequest | null) => dispatch({ type: 'unsettled', request }),
      built: (program: Program) => dispatch({ type: 'built', program }),
    }),
    [state],
  )
}
