import { create } from 'zustand'
import { PHONE_OWNER } from '@lyftr/shared'
import { backupFiles } from './backupFiles'
import { useAuthStore, useLogOutbox, useWorkoutOutbox, useWorkoutSession } from './lyftr'

/** Out of the account and off the phone: the next person here finds nothing. Should the data resist, it
 *  is left at rest under its account, which nobody else is let into (useEnter). */
export const leavePhone = () => backupFiles!.erase().catch(() => useAuthStore.getState().logout())

/** An account was deleted and Apple still lists the app. Welcome says so (AppleLeftSheet): the page that
 *  deleted it is gone with the data. */
export const useAppleLeft = create(() => ({ left: false }))

const ofPhone = (e: { server_url: string }) => e.server_url === PHONE_OWNER.server_url

/** What was logged and has not reached the phone's own data yet. */
export function useStillSaving(): number {
  const workouts = useWorkoutOutbox((s) => s.entries.filter(ofPhone).length)
  const logs = useLogOutbox((s) => s.entries.filter(ofPhone).length)
  return workouts + logs
}

export const useWorkoutRunning = () => useWorkoutSession((s) => s.session?.owner?.server_url === PHONE_OWNER.server_url)
