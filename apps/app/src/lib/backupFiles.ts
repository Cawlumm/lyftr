// Saving, loading and deleting the phone's own data. Loaded only by phone-only files, and null with
// the phone switch off: every row that would offer one of these is absent then.
import { Platform } from 'react-native'
import { Directory, File } from 'expo-file-system'
import {
  PARKED_SESSIONS_KEY, PHONE_OWNER, onboardingPendingKey, todayStr, type ActiveSession, type BackupPreview,
} from '@lyftr/shared'
import { loadDocumentPicker } from './documentModules'
import {
  editQueues, phoneData, useAuthStore, useBests, useLastSets, useLogOutbox, useSettingsStore,
  useTrainingHistory, useUsualFood, useWorkoutOutbox, useWorkoutSession,
} from './lyftr'
import { forgetGoals } from './goalsStorage'
import { forgetCurrentProgram } from './currentProgram'
import { PICKED_DAY_KEY, forgetPickedDay } from './pickedDay'
import { phoneAccount, reread } from './phoneAccount'
import { saveExport } from './saveExport'
import { storage } from './storage'
import { useWorkoutOutcome } from './workoutOutcome'

const MONTH_MS = 30 * 24 * 60 * 60 * 1000
/** Far above years of training; past it the phone would run out of memory reading it. */
const MAX_FILE_BYTES = 100 * 1024 * 1024

/** Notes kept whole for one owner, under the keys their own files write them. */
const OWNED_NOTES = ['lyftr_week', 'lyftr_days_trained', 'lyftr_new_starter', 'lyftr_onboarding_draft', PICKED_DAY_KEY]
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
  forgetPickedDay()
  await forgetCurrentProgram()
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
  await forgetGoals()
  useLastSets.getState().forget()
  useUsualFood.getState().forget()
  useBests.getState().forget()
  useTrainingHistory.getState().reset()
  useWorkoutOutcome.getState().clear()
}

// Every failure here is said on screen in a few words; the error itself goes to the log.
const warn = (step: string, error: unknown) =>
  console.warn(`[backup] ${step} failed:`, String(error), String((error as { cause?: unknown } | null)?.cause ?? ''))

const logged = <A extends unknown[], R>(step: string, run: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
  try {
    return await run(...args)
  } catch (error) {
    warn(step, error)
    throw error
  }
}

const fileName = () => `lyftr-backup-${todayStr()}.json`

// The picked file's text. On Android it is read where it lies: the picker's own copy is in a cache
// that Expo Go does not let the app open. The older module is a second way to the same bytes.
async function textOf(uri: string): Promise<string> {
  try {
    return await new File(uri).text()
  } catch (error) {
    warn('read', error)
  }
  try {
    const legacy = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')
    return await legacy.readAsStringAsync(uri)
  } catch (error) {
    warn('read again', error)
    throw Object.assign(new Error('the file could not be read'), { backupReason: 'unread', cause: error })
  }
}

/** Everything here was in the person's account within the month. */
const backedUp = () => {
  const { session, at, problem, refused } = phoneAccount?.use.getState() ?? {}
  return session === 'in' && !!at && refused === 0 && (problem === null || problem === 'signal' || problem === 'server') && Date.now() - Date.parse(at) < MONTH_MS
}

/** Not known yet: the account is still being read, or its first exchange is under way. */
const settling = () => {
  if (!phoneAccount) return false
  const { isHydrated, session, at, problem } = phoneAccount.use.getState()
  return !isHydrated || (session === 'in' && !at && problem === null)
}

const onDevice = (device: NonNullable<typeof phoneData>) => ({
  /** When the last file was made, and whether it is known to lie where the person put it. */
  lastSaved: logged('last saved', async (): Promise<{ at: string; here: boolean } | null> => {
    const at = await device.backup.lastSaved()
    return at ? { at, here: await device.backup.lastSavedHere() } : null
  }),

  /** The whole of the phone's data, to the share sheet. */
  save: logged('share', async (dialogTitle: string): Promise<void> => {
    const text = await device.backup.write()
    await saveExport({ text, fileName: fileName(), mimeType: 'application/json' }, { dialogTitle })
    // The file has been made whether or not the date of it can be noted.
    await device.backup.markSaved().catch((error) => warn('note the date', error))
  }),

  /** Android's share sheet has no way to keep a file on the phone, so this writes it into a folder the
   *  person picks, with no network. False when they pick none. Null where the sheet can do it. */
  saveHere: Platform.OS !== 'android' ? null : logged('save', async (): Promise<boolean> => {
    let folder: Directory
    try {
      folder = await Directory.pickDirectoryAsync()
    } catch (error) {
      if (/cancel/i.test(String(error))) return false
      throw error
    }
    const text = await device.backup.write()
    const file = folder.createFile(fileName(), 'application/json')
    try {
      await file.write(text)
    } catch (error) {
      // Half a file is worse than none.
      try { file.delete() } catch { /* nothing to remove */ }
      throw error
    }
    await device.backup.markSaved(true).catch((error) => warn('note the date', error))
    return true
  }),

  /** The file the person picks, read and not yet loaded. Null when they pick none. */
  pick: logged('load', async (): Promise<BackupPreview | null> => {
    const picker = await loadDocumentPicker()
    // Any type: providers name a JSON file in too many ways. iOS needs the copy to read it.
    const copy = Platform.OS !== 'android'
    const res = await picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: copy, multiple: false })
    const asset = res.canceled ? null : res.assets?.[0]
    if (!asset) return null
    try {
      if ((asset.size ?? 0) > MAX_FILE_BYTES) throw Object.assign(new Error('too large'), { backupReason: 'foreign' })
      return await device.backup.read(await textOf(asset.uri))
    } finally {
      // The whole history; a copy should not sit in the cache. Never the person's own file.
      if (copy) try { new File(asset.uri).delete() } catch { /* already gone */ }
    }
  }),

  // An account that is kept in step is a copy of its own.
  due: logged('reminder', async (): Promise<boolean> => !settling() && !backedUp() && device.backup.due()),
  later: logged('reminder', async (): Promise<void> => device.backup.later()),

  trouble: () => device.backup.trouble(),

  /** All or nothing. `broken` puts a database that cannot be opened aside first; a failure after
   *  that says so (`putAside`), as something has changed. */
  load: logged('write', async (preview: BackupPreview, { bringBackDeleted = false, broken = false }: { bringBackDeleted?: boolean; broken?: boolean } = {}): Promise<void> => {
    // A new database is a new person, under the same owner as the one in the database put aside.
    const moved = broken && (await device.backup.setAside())
    if (moved) await forgetKept()
    try {
      await device.backup.load(preview, { bringBackDeleted })
    } catch (error) {
      throw moved ? Object.assign(new Error('not loaded'), { putAside: true, cause: error }) : error
    }
    if (useAuthStore.getState().isAuthenticated) {
      void useSettingsStore.getState().changeServer()
      return reread()
    }
    useAuthStore.setState({ phoneFailed: false })
    await useAuthStore.getState().enterPhone()
  }),

  /** Everything, and on to the first screen. */
  erase: logged('erase', async (): Promise<void> => {
    // What is kept beside the database goes first: killed half way, nothing of this person is left
    // for the next. And again at the end, for what a screen wrote meanwhile.
    await forgetKept()
    // Before the data: a visit on its way must not bring the account's back. The account keeps its own.
    await phoneAccount?.signOut()
    await device.erase()
    if (useAuthStore.getState().place === 'phone') await useAuthStore.getState().logout()
    useAuthStore.setState({ phoneData: false })
    await forgetKept()
  }),

  /** Puts a database that cannot be opened aside, and looks again. */
  startAgain: logged('start again', async (): Promise<void> => {
    if (await device.backup.setAside()) await forgetKept()
    await useAuthStore.getState().hydrate()
  }),
})

export const backupFiles = phoneData && onDevice(phoneData)
