// Who answers: the server, or the phone's own data (docs/guides/phone.md). The screens keep
// calling the same functions; `switchBackend` is the one place that decides where a call goes.
import type { StoreApi, UseBoundStore } from 'zustand'
import type { LyftrClient, ServerInfo } from './client'
import type { Change, ChangesHeld } from './pro/types'
import type { StorageAdapter } from './storage'
import { underWay } from './utils/underWay'
import type { Grant, AccountProof, SignInMethods, SocialSignInRequest, User } from './types'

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
  /** What the weeks in a row are counted from besides the workouts. */
  weeks: {
    held(): Promise<WeeksHeld>
    /** A new one, or with `uid` another version of one that is there. Answers its uid. */
    savePause(pause: { uid?: string; from: string; to?: string | null }): Promise<string>
    removePause(uid: string): Promise<void>
    /** The changed weeks (phone/weekChange.ts). */
    changes(): Promise<ChangesHeld>
    /** Keeps these of a program: new ones, and the end of one that is kept. Answers all there are. */
    saveChanges(programId: number, changes: readonly Change[]): Promise<ChangesHeld>
  }
  /** Keeps this phone in step with the others of an account. */
  sync: PhoneSync
  photos: PhonePhotos
  account(deps: AccountDeps): PhoneAccount
  backend(hooks: { onHistoryChanged: (workoutId?: number) => void }): Backend
  info: ServerInfo
}

export type PhotoSize = 'thumb' | 'full'

/** The account's side of the photos, with the session of whoever is signed in. */
export interface PhotoRemote {
  list(): Promise<string[]>
  send(id: string, part: unknown): Promise<unknown>
  get(id: string, size: PhotoSize): Promise<Blob>
  remove(id: string): Promise<unknown>
}

/** What the account does with the photos of own exercises (phone/photos.ts). */
export interface PhonePhotos {
  /** Whether a new one may be added: the hosted service said that it keeps them. */
  allowed(): boolean
  allow(yes: boolean): void
  connect(remote: PhotoRemote | null): void
  /** Photos that are on this phone alone. `refused`: the service will not take them. */
  waiting(): Promise<{ waiting: number; refused: number }>
  /** After a visit that left nothing unsent: sends what waits, and removes from the account and from here
   *  what no exercise has any more. `visit` makes another visit. Rejects when something has to wait. */
  step(visit: () => Promise<void>, pressed?: boolean): Promise<void>
}

/** The days planned from each of these Mondays on, and the time somebody was ill or away. */
export interface WeeksHeld {
  numbers: { week: string; days: number }[]
  pauses: { uid: string; from: string; to?: string }[]
}

/** What the phone's person asks an account for. */
export interface AccountDeps {
  storage: StorageAdapter
  /** The hosted service. */
  url: string
  /** The person on the phone is the one using the app. */
  inUse: () => boolean
  isForeground: () => boolean
  /** Documents of these kinds came from another phone. */
  onReceived: (kinds: Set<string>) => void
}

export interface PhoneAccountState {
  /** What the service last said with a session; null before it has said anything. Kept while signed in. */
  grant?: Grant | null
  /** `ended`: the server no longer knows the session; the same person has to sign in again. */
  session: 'none' | 'in' | 'ended'
  email: string | null
  /** The account was asked to be deleted and the answer never came. With an ended session it is most
   *  likely gone, and signing in again cannot work. Nothing is ever erased because of it. */
  deleting: boolean
  isHydrated: boolean
  /** When both sides were last known to hold the same. */
  at: string | null
  /** Changes here that are on no server yet. */
  waiting: number
  /** Entries the server will not take as they are. */
  refused: number
  /** Photos among the two above. No backup file holds them. */
  photos: number
  /** Those of them the server will not take. */
  photosRefused: number
  /** The service keeps photos of own exercises. */
  photosOn: boolean
  /** Why the last visit did not do all: no signal, no answer of the server's, the data is another
   *  account's, or what the server said (SyncTrouble). */
  problem: SyncTrouble | 'signal' | 'server' | 'other' | null
}

export interface AccountStart {
  /** The data on this phone was another account's and is to become this one's. Asked of the person. */
  adopt?: boolean
}

/** An account the phone's data is kept in step with. The phone goes on answering every screen. */
export interface PhoneAccount {
  use: UseBoundStore<StoreApi<PhoneAccountState>>
  hydrate(): Promise<void>
  /**
   * Signs in, makes the phone's person if there is none, and gets what the account holds. True: all of
   * it is here, so the settings say whether onboarding is still to come. False: it comes later, by
   * itself. Rejects as the server did, or with an OtherAccountError. The caller enters the phone after it.
   */
  signIn(email: string, password: string, how?: AccountStart): Promise<boolean>
  register(email: string, password: string, extra?: { inviteCode?: string; consent?: boolean }, how?: AccountStart): Promise<boolean>
  /** Signs in with a provider's proof, which makes the account the first time. The server takes a proof
   *  once and its answer is kept, so the same one may be asked again after an OtherAccountError or a false. */
  social(request: SocialSignInRequest, how?: AccountStart): Promise<boolean>
  /** How this account can be signed in to. */
  signInMethods(): Promise<SignInMethods>
  /** Asks what comes with a session, for one from before the shop opened. Never rejects. */
  askGrant(): Promise<void>
  /** The proof is a password or a sign-in with a provider. Every other device is signed out. */
  setPassword(next: string, proof: AccountProof): Promise<void>
  /** Every other device is signed out. The data goes on belonging to the account, under its new address. */
  changeEmail(email: string, currentPassword: string): Promise<User>
  /** The data stays, and what was not sent stays marked for the next sign-in to this account. */
  signOut(): Promise<void>
  /** Deletes the account and all the server has of it. The data on this phone stays, and no other
   *  account is given it. Without an answer `deleting` stays until one tells. False: Apple still lists the app, and only the person can take it off. */
  deleteAccount(proof: AccountProof): Promise<boolean>
  /** A visit at once. True: it was made. */
  now(): Promise<boolean>
  /** The app was opened or came to the front. */
  opened(): void
  /** The app goes to the back. */
  closing(): void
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
  /** The account's first download has not come to its end: what is here is only some of it. */
  partial: boolean
  account: string | null
  /** When everything here was last known to be on the server, and everything there here. */
  at: string | null
  /** Changes made here that no server has. */
  waiting: number
  /** Documents the server will not take as they are. */
  refused: number
}

export interface SyncResult { changed: Set<string>; trouble: SyncTrouble | null }

export interface AccountPerson {
  id: number
  email: string
  /** Its deletion was asked for, and no answer has said yet whether it is gone. */
  deleting?: true
}

export interface PhoneSync {
  /** Until both sides hold the same. Rejects when the server cannot be asked; what was done stays. */
  /** `pressed`: the person asked, so what was refused lately is sent again too. */
  run(account: string, send: SyncSend, onReceived?: (changed: Set<string>) => void, pressed?: boolean): Promise<SyncResult>
  state(): Promise<SyncState>
  /** Who is signed in, kept with the data: a phone put back from its own backup still knows it. */
  person(): Promise<AccountPerson | null>
  setPerson(person: AccountPerson | null): Promise<void>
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
      (...args: unknown[]) => underWay(((phone() ?? server) as unknown as Groups)[group][name](...args)),
    ])),
  ]))
  return { api, authAPI, ...switched } as unknown as LyftrClient
}

// A refusal by the phone, in the shape of the server's, so that apiErrorMessage, isNotFound and
// outboxVerdict read it unchanged. `code` is one of the server's; `phone` says whose words it needs.
export function phoneError(status: number, code: string, params?: Record<string, unknown>) {
  return Object.assign(new Error(code), { response: { status, data: { error: code, code, params }, phone: true } })
}
