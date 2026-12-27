// Who answers: the server, or the phone's own data (docs/guides/phone.md). The screens keep
// calling the same functions; `switchBackend` is the one place that decides where a call goes.
import type { LyftrClient, ServerInfo } from './client'
import type { User } from './types'

// Every call the phone has to answer. `api` and `authAPI` talk to a server by definition. A
// function added to the client is a type error here until the phone answers it too.
export type Backend = Omit<LyftrClient, 'api' | 'authAPI'>

/** The phone's own data, as the app is given it. Null on the web, which has none. */
export interface Phone {
  /** Opens the database. Null: no person here yet. */
  find(): Promise<{ user: User; inUse: boolean } | null>
  /** Makes the person, or takes up the one that is here. */
  start(): Promise<User>
  /** Keeps the data and marks it as not in use. */
  rest(): Promise<void>
  /** Removes everything. */
  erase(): Promise<void>
  backup: PhoneBackup
  /** Keeps this phone in step with the others of an account. */
  sync: PhoneSync
  backend(hooks: { onHistoryChanged: (workoutId?: number) => void }): Backend
  info: ServerInfo
}

/** A document as it travels between the phones of one account (phone/syncText.ts). */
export interface SyncDoc {
  uid: string
  kind: string
  day: string | null
  at: string | null
  edited_at: string
  deleted_at: string | null
  /** Null on a deleted one. */
  body: Record<string, any> | null
}
export interface SyncRequest { epoch: string; after: number; push?: string; docs?: SyncDoc[] }
export interface SyncAnswer { epoch: string; seq: number; more: boolean; parcels: SyncDoc[][] }
/** One request. Null: nothing is new. Rejects as the client does. */
export type SyncSend = (request: SyncRequest) => Promise<SyncAnswer | null>

/** What keeps a phone from being in step although the server answered. What is here stays here. */
export type SyncTrouble =
  | 'lapsed' // the plan has ended: takes, does not store
  | 'full' // the account has no room
  | 'clock' // this phone's date is far ahead

export interface SyncState {
  account: string | null
  /** When everything here was last known to be on the server, and everything there here. */
  at: string | null
  /** Changes made here that no server has. */
  waiting: number
  /** Documents the server will not take as they are. */
  refused: number
}

export interface SyncResult { changed: Set<string>; trouble: SyncTrouble | null }

export interface PhoneSync {
  /** Until both sides hold the same. Rejects when the server cannot be asked; what was done stays. */
  run(account: string, send: SyncSend, onReceived?: (changed: Set<string>) => void): Promise<SyncResult>
  state(): Promise<SyncState>
  /** Lets the data here go into another account: nothing of it counts as sent. */
  forget(): Promise<void>
  /** After every change made on this phone. Answers how to stop listening. */
  onEdited(tell: () => void): () => void
}

/** A backup file as read, before anything is written. */
export interface BackupPreview {
  /** When the file was made, if it says. */
  exportedAt: string | null
  /** Rows of each kind the file holds. */
  counts: Record<string, number>
  /** How many of them were deleted on this phone. */
  deletedHere: number
  /** Loading it would add and change nothing: every row is here, as late or later. */
  allHere?: boolean
  /** Rows that break a limit and will not be loaded. */
  leftOut: number
  /** For `load`. */
  contents: unknown
}

/** The phone's data as a file (phone/backupFile.ts). */
export interface PhoneBackup {
  /** The whole of it, as the file's text. */
  write(): Promise<string>
  /** `here`: the file was written where the person put it, not only offered to share. */
  markSaved(here?: boolean): Promise<void>
  /** Whether the last file is known to have been written. */
  lastSavedHere(): Promise<boolean>
  /** Whether to say, quietly, that there is no recent file. */
  due(): Promise<boolean>
  /** "Not now": `due` answers no for a while. */
  later(): Promise<void>
  /** When a file was last made here. */
  lastSaved(): Promise<string | null>
  /** Rejects with `backupReason` for a file that is not loaded; changes nothing. */
  read(text: string): Promise<BackupPreview>
  /** All or nothing. Makes the person when there is none. */
  load(preview: BackupPreview, opts?: { bringBackDeleted?: boolean }): Promise<void>
  /** Why the database does not open now; null when it does. */
  trouble(): Promise<'unreadable' | 'full' | 'newer' | 'upgrade' | 'other' | null>
  /** Puts away a database nothing can read, over none put away before. False when it opens and
   *  stays; rejects when it does not open for a reason that moving would not answer. */
  setAside(): Promise<boolean>
}

type Groups = Record<string, Record<string, (...args: unknown[]) => unknown>>

// An object of the client's own shape. Each method asks `phone()` when it is called, not when it
// was taken, and the objects stay plain and writable: the app replaces the two `delete`s.
export function switchBackend(server: LyftrClient, phone: () => Backend | null): LyftrClient {
  const { api, authAPI, ...groups } = server
  const switched = Object.fromEntries(Object.entries(groups as unknown as Groups).map(([group, methods]) => [
    group,
    Object.fromEntries(Object.keys(methods).map((name) => [
      name,
      (...args: unknown[]) => ((phone() ?? server) as unknown as Groups)[group][name](...args),
    ])),
  ]))
  return { api, authAPI, ...switched } as unknown as LyftrClient
}

// A refusal by the phone, in the shape of the server's, so that apiErrorMessage, isNotFound and
// outboxVerdict read it unchanged. `code` is one of the server's; `phone` says whose words it needs.
export function phoneError(status: number, code: string, params?: Record<string, unknown>) {
  return Object.assign(new Error(code), { response: { status, data: { error: code, code, params }, phone: true } })
}
