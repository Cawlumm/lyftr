// Where this phone keeps a person's goal plans (components/goals/store.ts). Its own file, so that what
// erases the phone's data does not load the goals.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { PHONE_OWNER } from '@lyftr/shared'
import { phoneNotifications } from './notifications'

const PREFIX = 'lyftr_goals:'
export const goalsKey = (owner: string) => `${PREFIX}${owner}`

/** The goal reminders the phone may hold: the due day's, and the one a week after it. */
export const GOAL_REMINDERS = { due: 'lyftr.goal-reminder', again: 'lyftr.goal-reminder-again' } as const

/** Takes the reminders off a phone whose build has no goal plans. What is kept of the goals stays. A phone
 *  that never had a goal does not even load the notification library. */
export async function quietGoalReminders(): Promise<void> {
  try {
    if (!phoneNotifications.supported() || !(await AsyncStorage.getAllKeys()).some((key) => key.startsWith(PREFIX))) return
    for (const id of Object.values(GOAL_REMINDERS)) {
      await phoneNotifications.cancel(id)
      await phoneNotifications.dismiss(id)
    }
  } catch { /* tried again at the next start */ }
}

/** Removes what is kept for the phone's own person: their data is being erased. */
export const forgetGoals = (owner = `${PHONE_OWNER.user_id}@${PHONE_OWNER.server_url}`) =>
  AsyncStorage.removeItem(goalsKey(owner)).catch(() => {})
