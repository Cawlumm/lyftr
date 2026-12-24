// Saving, loading and deleting the phone's own data. Loaded only by phone-only files, and null with
// the phone switch off: every row that would offer one of these is absent then.
import { File } from 'expo-file-system'
import {
  PARKED_SESSIONS_KEY, PHONE_OWNER, onboardingPendingKey, todayStr, type ActiveSession, type BackupPreview,
} from '@lyftr/shared'
import { loadDocumentPicker } from './documentModules'
import {
  editQueues, phoneData, useAuthStore, useBests, useLastSets, useLogOutbox, useSettingsStore,
  useTrainingHistory, useUsualFood, useWorkoutOutbox, useWorkoutSession,
} from './lyftr'
import { saveExport } from './saveExport'
import { storage } from './storage'
import { useWorkoutOutcome } from './workoutOutcome'

/** Far above years of training; past it the phone would run out of memory reading it. */
const MAX_FILE_BYTES = 100 * 1024 * 1024

// What the app keeps beside the database for the person on the phone. The next person here has the
// same owner, so none of it may stay.
async function forgetKept() {
  await useWorkoutOutbox.getState().removeForUser(PHONE_OWNER)
  await useLogOutbox.getState().removeForUser(PHONE_OWNER)
  await editQueues.removeForUser(PHONE_OWNER)
  const session = useWorkoutSession.getState()
  if (session.session?.owner?.server_url === PHONE_OWNER.server_url) session.cancelSession()
  const parked = JSON.parse((await storage.get(PARKED_SESSIONS_KEY)) ?? '[]') as ActiveSession[]
  const others = parked.filter((p) => p.owner?.server_url !== PHONE_OWNER.server_url)
  if (others.length) await storage.set(PARKED_SESSIONS_KEY, JSON.stringify(others))
  else await storage.remove(PARKED_SESSIONS_KEY)
  await storage.remove(onboardingPendingKey(PHONE_OWNER))
  useLastSets.getState().forget()
  useUsualFood.getState().forget()
  useBests.getState().forget()
  useTrainingHistory.getState().reset()
  useWorkoutOutcome.getState().clear()
}

// What the app has read is read again.
function reread() {
  void useSettingsStore.getState().changeServer()
  useLastSets.getState().changed()
  useBests.getState().changed()
  useUsualFood.getState().forget()
  useTrainingHistory.getState().reset()
}

const onDevice = (device: NonNullable<typeof phoneData>) => ({
  lastSaved: async (): Promise<string | null> => device.backup.lastSaved(),

  /** The whole of the phone's data, to the share sheet. */
  save: async (dialogTitle: string): Promise<void> => {
    const text = await device.backup.write()
    await saveExport({ text, fileName: `lyftr-backup-${todayStr()}.json`, mimeType: 'application/json' }, { dialogTitle })
    // The share sheet does not say whether the file was kept, only that one was made.
    await device.backup.markSaved()
  },

  /** The file the person picks, read and not yet loaded. Null when they pick none. */
  pick: async (): Promise<BackupPreview | null> => {
    const picker = await loadDocumentPicker()
    // Any type: providers name a JSON file in too many ways. A copy, which can always be read.
    const res = await picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false })
    const asset = res.canceled ? null : res.assets?.[0]
    if (!asset) return null
    try {
      if ((asset.size ?? 0) > MAX_FILE_BYTES) throw Object.assign(new Error('too large'), { backupReason: 'foreign' })
      return await device.backup.read(await new File(asset.uri).text())
    } finally {
      // The whole history; it should not sit in the cache.
      try { new File(asset.uri).delete() } catch { /* already gone */ }
    }
  },

  trouble: () => device.backup.trouble(),

  /** All or nothing. `broken` puts a database that cannot be opened aside first; a failure after
   *  that says so (`putAside`), as something has changed. */
  load: async (preview: BackupPreview, { bringBackDeleted = false, broken = false } = {}): Promise<void> => {
    // A new database is a new person, under the same owner as the one in the database put aside.
    const moved = broken && (await device.backup.setAside())
    if (moved) await forgetKept()
    try {
      await device.backup.load(preview, { bringBackDeleted })
    } catch (error) {
      throw moved ? Object.assign(new Error('not loaded'), { putAside: true, cause: error }) : error
    }
    if (useAuthStore.getState().isAuthenticated) return reread()
    useAuthStore.setState({ phoneFailed: false })
    await useAuthStore.getState().enterPhone()
  },

  /** Everything, and on to the first screen. */
  erase: async (): Promise<void> => {
    await device.erase()
    if (useAuthStore.getState().place === 'phone') await useAuthStore.getState().logout()
    useAuthStore.setState({ phoneData: false })
    await forgetKept()
  },

  /** Puts a database that cannot be opened aside, and looks again. */
  startAgain: async (): Promise<void> => {
    if (await device.backup.setAside()) await forgetKept()
    await useAuthStore.getState().hydrate()
  },
})

export const backupFiles = phoneData && onDevice(phoneData)
