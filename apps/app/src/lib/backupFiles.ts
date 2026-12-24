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

/** Notes kept whole for one owner, under the keys their own files write them. */
const OWNED_NOTES = ['lyftr_week', 'lyftr_new_starter', 'lyftr_onboarding_draft']
const SETTINGS_COPY = 'lyftr_settings_copy'
const PHONE_SLOT = `${PHONE_OWNER.user_id}@${PHONE_OWNER.server_url}`

const readNote = async (key: string): Promise<any> => {
  try {
    return JSON.parse((await storage.get(key)) ?? 'null')
  } catch {
    return null
  }
}

async function forgetNotes() {
  for (const key of OWNED_NOTES) {
    // The starter's owner is written as one string.
    const owner = (await readNote(key))?.owner
    if (owner === PHONE_SLOT || owner?.server_url === PHONE_OWNER.server_url) await storage.remove(key)
  }
  // Every account's settings are in one note: only the phone's go.
  const copies = await readNote(SETTINGS_COPY)
  if (copies && PHONE_SLOT in copies) {
    delete copies[PHONE_SLOT]
    await storage.set(SETTINGS_COPY, JSON.stringify(copies))
  }
}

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
  await forgetNotes()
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
    // The file has been made whether or not the date of it can be noted.
    await device.backup.markSaved().catch(() => {})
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
    // What is kept beside the database goes first: killed half way, nothing of this person is left
    // for the next. And again at the end, for what a screen wrote meanwhile.
    await forgetKept()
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
