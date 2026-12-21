import { useMemo, useReducer } from 'react'
import { uuidV4, type Program } from '@lyftr/shared'
import type { Days, Experience, Goal, WeightUnit } from './options'

export const STEPS = ['goal', 'training', 'equipment', 'units', 'building', 'plan'] as const
export type StepKey = (typeof STEPS)[number]

export interface Answers {
  goal: Goal | null
  days_per_week: Days | null
  experience: Experience | null
  equipment: string[]
  // Null until picked: the units step shows the device's own default and saves it on Continue.
  unit: WeightUnit | null
}

export interface FlowState {
  index: number
  answers: Answers
  // Names the starter plan request for the whole session, so a retry (or a re-entry) asks the
  // server for the same program instead of making another.
  clientId: string
  // The plan the building step got back; null until built, and still null if it was skipped.
  program: Program | null
  // Answers the person has touched. An empty list means "not asked" until it has been touched:
  // untouched, nothing is sent; touched and emptied (equipment picked then unpicked), the empty
  // list is sent, so the account stops holding what was saved a step ago.
  touched: readonly (keyof Answers)[]
}

export type FlowAction =
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'skip' }
  | { type: 'set'; patch: Partial<Answers> }
  | { type: 'toggleEquipment'; value: string }
  | { type: 'built'; program: Program }

// The fields each step asks for; skipping a step clears these and nothing else.
const FIELDS: Record<StepKey, readonly (keyof Answers)[]> = {
  goal: ['goal'],
  training: ['days_per_week', 'experience'],
  equipment: ['equipment'],
  units: ['unit'],
  building: [],
  plan: [],
}

export const EMPTY_ANSWERS: Answers = { goal: null, days_per_week: null, experience: null, equipment: [], unit: null }

export function initialFlow(answers: Partial<Answers> = {}, clientId: string = uuidV4()): FlowState {
  return { index: 0, answers: { ...EMPTY_ANSWERS, ...answers }, clientId, program: null, touched: [] }
}

// Only the goal is asked for before moving on; every other question can be left alone.
export function canContinue(step: StepKey, answers: Answers): boolean {
  return step === 'goal' ? answers.goal !== null : true
}

function advance(state: FlowState): FlowState {
  return state.index >= STEPS.length - 1 ? state : { ...state, index: state.index + 1 }
}

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  const step = STEPS[state.index]
  switch (action.type) {
    case 'next':
      return canContinue(step, state.answers) ? advance(state) : state
    case 'back':
      // The answers were consumed by the plan that was built from them: no way back from there.
      return state.index === 0 || step === 'building' || step === 'plan' ? state : { ...state, index: state.index - 1 }
    case 'skip': {
      const answers = { ...state.answers }
      for (const f of FIELDS[step]) Object.assign(answers, { [f]: EMPTY_ANSWERS[f] })
      // Skip is "leave this alone": nothing is saved for the step, so whatever the account already
      // holds for it stays (the screen sends nothing on Skip), and the step no longer counts as touched.
      return advance({ ...state, answers, touched: state.touched.filter((f) => !FIELDS[step].includes(f)) })
    }
    case 'set':
      return { ...state, answers: { ...state.answers, ...action.patch } }
    case 'built':
      return state.program ? state : { ...state, program: action.program }
    case 'toggleEquipment': {
      const has = state.answers.equipment.includes(action.value)
      const equipment = has ? state.answers.equipment.filter((v) => v !== action.value) : [...state.answers.equipment, action.value]
      return { ...state, answers: { ...state.answers, equipment }, touched: state.touched.includes('equipment') ? state.touched : [...state.touched, 'equipment'] }
    }
  }
}

// What a save sends: the answered fields only, so an unanswered question never overwrites what
// the account holds. `done` adds the flag the server turns into onboarded_at.
export interface SavePayload {
  goal?: Goal
  days_per_week?: number
  experience?: Experience
  equipment?: string[]
  weight_unit?: WeightUnit
  onboarding_done?: true
}

export function buildSavePayload(answers: Answers, done = false, touched: FlowState['touched'] = []): SavePayload {
  const out: SavePayload = {}
  if (answers.goal) out.goal = answers.goal
  if (answers.days_per_week) out.days_per_week = answers.days_per_week
  if (answers.experience) out.experience = answers.experience
  if (answers.unit) out.weight_unit = answers.unit
  if (answers.equipment.length > 0 || touched.includes('equipment')) out.equipment = answers.equipment
  if (done) out.onboarding_done = true
  return out
}

// The state of the flow and its moves. No network here: a screen saves (payload) and then calls
// next, so a failed save leaves the step where it was.
export function useOnboardingFlow(initial?: Partial<Answers>) {
  const [state, dispatch] = useReducer(flowReducer, initial, (a) => initialFlow(a))
  const step = STEPS[state.index]
  return useMemo(
    () => ({
      step,
      index: state.index,
      total: STEPS.length,
      answers: state.answers,
      clientId: state.clientId,
      program: state.program,
      isFirst: state.index === 0,
      isLast: state.index === STEPS.length - 1,
      canContinue: canContinue(step, state.answers),
      payload: (done = false) => buildSavePayload(state.answers, done, state.touched),
      next: () => dispatch({ type: 'next' }),
      back: () => dispatch({ type: 'back' }),
      skip: () => dispatch({ type: 'skip' }),
      setAnswer: <K extends keyof Answers>(key: K, value: Answers[K]) => dispatch({ type: 'set', patch: { [key]: value } }),
      built: (program: Program) => dispatch({ type: 'built', program }),
      toggleEquipment: (value: string) => dispatch({ type: 'toggleEquipment', value }),
    }),
    [state, step],
  )
}
