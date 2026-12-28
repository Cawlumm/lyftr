import type { StarterPlanRequest } from '@lyftr/shared'
import type { Answers } from './useOnboardingFlow'

// What a skipped question stands for. The plan is built from these and the plan page says so.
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

/** Whether two requests ask for the same plan. */
export const sameRequest = (a: StarterPlanRequest, b: StarterPlanRequest): boolean =>
  a.client_id === b.client_id && a.goal === b.goal && a.days_per_week === b.days_per_week && a.experience === b.experience &&
  [...a.equipment].sort().join() === [...b.equipment].sort().join()
