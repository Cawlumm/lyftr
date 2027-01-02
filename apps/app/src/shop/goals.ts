// The one door to the goal plans, and the one switch: shut in the first store version. Dev only, as the
// shop is: Metro folds __DEV__ to false in a release or web export and leaves the require out. To bring
// them back, make `goals` a plain require, as `fit` is in fit.ts; nothing else has to change, and every
// screen, the Pro page and the reminder follow.
import { useEffect, type ReactNode } from 'react'
import { quietGoalReminders } from '../lib/goalsStorage'
import type { GearId } from '../components/mascot'

export const goals: typeof import('../components/goals') | null = __DEV__ || process.env.EXPO_PUBLIC_TRY_GOALS === '1'
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? (require('../components/goals') as typeof import('../components/goals'))
  : null

/** Home's strip and, on a day off with a session due, its button. */
export const useHomeGoal: typeof import('../components/goals').useHomeGoal = goals ? goals.useHomeGoal : () => ({ strip: null, takeover: null })

/** The one pop-up, after a finished workout. */
export const useFinishPopup: typeof import('../components/goals').useFinishPopup = goals ? goals.useFinishPopup : () => ({ ask: () => false, sheet: null })

const BARE: readonly GearId[] = []

/** The mascot, dressed in what he has earned. */
export const useHomeGear: () => readonly GearId[] = goals ? goals.useHomeGear : () => BARE

/** With the door shut, one set by an earlier build is taken off: it would name what is not there. */
const useNoReminders = () => { useEffect(() => { void quietGoalReminders() }, []) }

/** The goal reminder, kept as the plan says. */
export const useReminders: (signedIn: boolean | undefined, canOpen: boolean) => void = goals ? goals.useReminders : useNoReminders

/** The reminder's own row in Settings. */
export const ReminderRow: () => ReactNode = goals ? goals.ReminderRow : () => null

/** The try page's reset: every way in shows again. */
export const forgetEntrances: () => Promise<void> = goals ? goals.forgetEntrances : async () => {}

/** What the phone holds next, for the try page. */
export const NextReminder: () => ReactNode = goals ? goals.NextReminder : () => null
