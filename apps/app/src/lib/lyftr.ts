// App-wide singletons: one API client + the Zustand stores, all bound to the mobile
// SecureStore/AsyncStorage adapter. Import these hooks anywhere in the app.
import * as Localization from 'expo-localization'
import { Keyboard, Platform, AppState } from 'react-native'
import {
  createClient,
  switchBackend,
  PHONE_OWNER,
  type Backend,
  createUseRestTimer,
  createUseDisplayName,
  createAuthStore,
  createServerStore,
  cloudServerUrl,
  createSettingsStore,
  createThemeStore,
  createLanguageStore,
  createWorkoutSession,
  createWorkoutOutbox,
  createLogOutbox,
  createBestsStore,
  createLastSetsStore,
  createUsualFoodStore,
  fillFromLast,
  lastTimesOfPayload,
  mergeLastTimes,
  createTrainingHistory,
  i18n,
  testServerConnection,
  useServerInfoFor,
  refreshServerInfoFor,
  type LastTimes,
  type OutboxEntry,
  type SessionOwner,
  applyProgramField, applyWorkoutField, createEditQueues, sendProgramField, sendWorkoutField, sentTogether,
  type ProgramEditApi,
} from '@lyftr/shared'
import { noteHistoryChange } from './historyChanges'
import { storage } from './storage'
import { listCurrentFirst } from './currentProgram'
import { DEMO_URL } from './demo'
import { useWorkoutOutcome } from './workoutOutcome'
import { phone } from '../phone'

// Web's own origin is its server, so it never offers the cloud. Unset on every build until the
// hosted service exists; then the app is exactly as before.
const defaultServerUrl = Platform.OS === 'web' ? '' : cloudServerUrl(process.env.EXPO_PUBLIC_CLOUD_SERVER_URL, { tailnet: __DEV__ })
// Web is served by its own server, the demo's included, so only the phone app can move to the demo.
const demoUrl = Platform.OS === 'web' ? '' : DEMO_URL

// Working on the phone with no server is being built behind this. Unset on every build: then the
// phone's data is never opened and the server answers everything.
const onPhone = process.env.EXPO_PUBLIC_PHONE === '1' ? phone : null
/** Whether the screens offer the phone way. False with the switch unset, and always on the web. */
export const phoneOffered = !!onPhone
/** The phone's own data, for what only the phone does with it (backupFiles.ts). */
export const phoneData = onPhone
/** The hosted service's address, or '' on a build that has none. */
export const hostedUrl = defaultServerUrl
/** Whether this is the hosted phone app: nobody uses it without an account, and that keeps a copy of
 *  the phone's data (lib/phoneAccount.ts). */
export const accountOffered = phoneOffered && !!hostedUrl
// There the hosted service is phoneAccount's alone, and a server is always the person's own.
const serverDefault = accountOffered ? '' : defaultServerUrl

// The account's own writes to workouts, wherever they were made.
const historyChanged = (workoutId?: number) => {
  noteHistoryChange()
  useLastSets.getState().changed(workoutId)
  useBests.getState().changed()
}

const serverClient = createClient(storage, {
  defaultServerUrl: serverDefault,
  demoUrl,
  // A failed refresh means the session is dead. Say that ONCE, in the one place that
  // owns it - the store - and let app/_layout.tsx's gate move the user. This used to
  // also call router.replace('/login') while leaving isAuthenticated true, so the gate
  // saw an authed user in the (auth) group and sent them back; the screens refetched, the
  // refresh failed again, and the two bounced until React threw "Maximum update depth
  // exceeded" and the app stopped answering presses until it was force-quit (#145).
  //
  // Fire-and-forget because this runs inside an axios interceptor, which cannot await.
  // logout() clears the same storage keys the interceptor already cleared, which is
  // harmless, and flips isAuthenticated - the part that was missing.
  onAuthFailure: () => {
    // A late answer from a server says nothing about the person on the phone.
    if (useAuthStore.getState().place !== 'phone') void useAuthStore.getState().logout()
  },
  getLocale: () => i18n.resolvedLanguage,
  // Any answer from the server is the cue that queued workouts can try again.
  onReachable: () => { void flushOutbox() },
  onHistoryChanged: historyChanged,
})

// The one place that picks who answers, asked at every call.
let phoneBackend: Backend | null = null
export const client = listCurrentFirst(switchBackend(serverClient, () => {
  if (!onPhone || useServerStore.getState().serverUrl !== PHONE_OWNER.server_url) return null
  return (phoneBackend ??= onPhone.backend({ onHistoryChanged: historyChanged }))
}), () => `${useAuthStore.getState().user?.id}@${useServerStore.getState().serverUrl}`)

// With a hosted service, using the phone takes an account. Until all of it has come once the person is
// still signing in: half of it would look like a new account, and the questions would make a second plan.
const holder = async () => {
  const [person, { account, partial }] = await Promise.all([onPhone!.sync.person(), onPhone!.sync.state()])
  return { signedIn: !!person && !!account && !partial, unclaimed: !account }
}

export const useAuthStore = createAuthStore(client, storage, onPhone && { phone: onPhone, server: () => useServerStore.getState(), ...(accountOffered ? { holder } : null) }, () => {
  // The server's address, which while on the phone waits in `homeUrl`.
  const server = useServerStore.getState()
  return server.phone ? server.homeUrl : server.serverUrl
})
export const useServerStore = createServerStore(storage, { defaultServerUrl: serverDefault, demoUrl })
// Ask the OS, not Intl: Hermes doesn't expose the device zone to JavaScript, so a
// polyfilled Intl.DateTimeFormat().resolvedOptions().timeZone reports "UTC" on
// every phone — which would look like the feature worked while doing nothing.
const detectTimezone = () => Localization.getCalendars()[0]?.timeZone ?? null

// Data on the phone belongs to the account that made it: the same user + server pair the outboxes key on.
// Unknown (not hydrated yet) or signed out is null, which the store reads as "change nothing".
const signedInAs = (): SessionOwner | null => {
  const auth = useAuthStore.getState()
  const server = useServerStore.getState()
  if (!auth.isHydrated || !server.isHydrated || !auth.isAuthenticated || !auth.user) return null
  return { user_id: auth.user.id, server_url: server.serverUrl }
}
export const useSettingsStore = createSettingsStore(client, storage, detectTimezone, () => signedInAs())
// Settings belong to an account. Without this, signing out and in as someone else kept the
// first account's unit and display name until the app restarted, because fetch() is a no-op
// once loaded — and the year recap drew that other person's name on an image made to share.
useAuthStore.subscribe((now, before) => {
  const left = before.isAuthenticated && !now.isAuthenticated
  const switched = !!before.user && !!now.user && before.user.id !== now.user.id
  if (left || switched) useSettingsStore.getState().reset()
  if (left || switched) {
    useLastSets.getState().forget()
    useUsualFood.getState().forget()
    useBests.getState().forget()
  }
})
// The session outlives a change of server address (the same instance by another name, or one that
// is briefly unreachable), but what was read from the last address does not come along. A server
// that does not know the session answers 401, and that ends it as it always has.
useServerStore.subscribe((now, before) => {
  if (before.isHydrated && now.serverUrl !== before.serverUrl && useAuthStore.getState().isAuthenticated) {
    void useSettingsStore.getState().changeServer()
  }
})
// The demo lasts as long as its session. Signing out goes back to the server used before, and so does
// a start that finds no session (the app closed while the demo was signing in). Left a moment after
// the sign-out, so the goodbye request is already on its way to the demo, never to another server.
useAuthStore.subscribe((now, before) => {
  if (before.isAuthenticated && !now.isAuthenticated) queueMicrotask(() => { if (!useAuthStore.getState().isAuthenticated) void useServerStore.getState().leaveDemo() })
})
const dropStaleDemo = () => {
  const auth = useAuthStore.getState()
  // A sign-in that could not be read may be the demo's: its mark stays for the next start.
  if (auth.isHydrated && useServerStore.getState().isHydrated && !auth.isAuthenticated && !auth.sessionUnread) void useServerStore.getState().leaveDemo()
}
useAuthStore.subscribe((now, before) => { if (now.isHydrated && !before.isHydrated) dropStaleDemo() })
useServerStore.subscribe((now, before) => { if (now.isHydrated && !before.isHydrated) dropStaleDemo() })
// The unit can be corrected behind a field someone is typing in: the keyboard goes, so the
// converted number is read before anything more is typed.
useSettingsStore.subscribe((now, before) => {
  if (now.settings.weight_unit !== before.settings.weight_unit) Keyboard.dismiss()
})
// Light-first on mobile, dark-first on web (per product; the old web app defaulted to dark, and
// index.html paints that dark surface before JS runs). The stored 'theme' key wins on both.
export const useThemeStore = createThemeStore(storage, Platform.OS === 'web' ? 'dark' : 'light')
// Raw device tags only; shared resolveLanguage() decides which supported language they mean.
const detectLanguages = () => Localization.getLocales().map((l) => l.languageTag)
export const useLanguageStore = createLanguageStore(storage, detectLanguages)
// Workout session state (active workout + gym UI position) — device-local via
// AsyncStorage; rest-timer state is in-memory only (see the store).
//
export const useWorkoutSession = createWorkoutSession(storage, {
  owner: signedInAs,
  lastTimes: () => lastTimesNow(),
  lifter: () => {
    const { settings, loaded, loadFailed } = useSettingsStore.getState()
    return { finished: useTrainingHistory.getState().finished, experience: loaded && !loadFailed ? settings.experience ?? '' : undefined }
  },
})
// How many workouts this account has finished, for the help a first workout gets. Home's own list
// fills it; it is asked for by itself only where a first workout can start without Home.
export const useTrainingHistory = createTrainingHistory({
  list: (limit) => client.workoutAPI.list({ limit }),
  owner: signedInAs,
  queued: () => {
    const me = signedInAs()
    return me ? useWorkoutOutbox.getState().entries.filter((e) => e.user_id === me.user_id && e.server_url === me.server_url).length : 0
  },
})
useSettingsStore.subscribe((now, before) => {
  if (!now.loaded || before.loaded) return
  const { onboarded_at, experience } = now.settings
  if (onboarded_at === null || experience === 'new') void useTrainingHistory.getState().refresh()
})
// "Last time" for each exercise, kept for when there is no signal (useLastTime.ts).
export const useLastSets = createLastSetsStore(client, storage, signedInAs, () => {
  // A workout started before there was anything to start it from: its blank sets are filled now.
  const { session, restoreSession } = useWorkoutSession.getState()
  if (!session) return
  const exercises = fillFromLast(session.exercises, lastTimesNow())
  if (JSON.stringify(exercises) !== JSON.stringify(session.exercises)) restoreSession({ ...session, exercises })
})
// What is usually eaten, yesterday's entries, own foods and favourites, kept for when there is no signal.
export const useUsualFood = createUsualFoodStore(client, storage, signedInAs)
// Every exercise's best sets really lifted, for Progress (and whatever else asks what the best was).
export const useBests = createBestsStore(client, storage, signedInAs)
// What the server last said, under what this phone has finished and not yet uploaded.
export function withQueued(last: LastTimes, entries: OutboxEntry[], userId: number | undefined, serverUrl: string): LastTimes {
  const queued = entries.filter((e) => e.state === 'pending' && e.user_id === userId && e.server_url === serverUrl)
  return mergeLastTimes(last, queued.flatMap((e) => lastTimesOfPayload(e.payload)))
}
// "Last time" as of this moment.
export const lastTimesNow = (): LastTimes =>
  withQueued(useLastSets.getState().last, useWorkoutOutbox.getState().entries,
    useAuthStore.getState().user?.id, useServerStore.getState().serverUrl)
// The pending toast goes too: its "Tap to undo" holds the last account's discarded workout.
let historyOf: string | null = null
const followAccount = () => {
  const me = signedInAs()
  const account = me ? `${me.user_id}@${me.server_url}` : null
  if (account !== historyOf) {
    historyOf = account
    useTrainingHistory.getState().reset()
    useLastSets.getState().follow()
    useUsualFood.getState().follow()
    useBests.getState().follow()
  }
  useWorkoutOutcome.getState().clear()
  void useWorkoutSession.getState().syncOwner()
}
useAuthStore.subscribe((now, before) => {
  if (now.isHydrated !== before.isHydrated || now.isAuthenticated !== before.isAuthenticated || now.user?.id !== before.user?.id) followAccount()
})
useServerStore.subscribe((now, before) => {
  if (now.isHydrated !== before.isHydrated || now.serverUrl !== before.serverUrl) followAccount()
})

// Rest-timer state derived from the session store above. Logic in @lyftr/shared.
// On the web AppState follows the page's visibility.
const inSight = (run: () => void) => {
  if (AppState.currentState !== 'background') { run(); return () => {} }
  const sub = AppState.addEventListener('change', (state) => { if (state === 'active') { sub.remove(); run() } })
  return () => sub.remove()
}
export const useRestTimer = createUseRestTimer(useWorkoutSession, inSight)

export const useDisplayName = createUseDisplayName(useSettingsStore, useAuthStore)

// /info of whoever answers. The phone answers for itself, with no request.
const probe: typeof testServerConnection = (url) =>
  onPhone && url === PHONE_OWNER.server_url ? Promise.resolve({ ok: true, info: onPhone.info }) : testServerConnection(url)

/** Whether whoever holds the data answers at all. */
export const serverAnswers = async (): Promise<boolean> => (await probe(useServerStore.getState().serverUrl)).ok

// The selected server's /info — version and whether it is taking new accounts. Same
// hook and same cache the web uses; only the store binding differs.
export const useServerInfo = () =>
  useServerInfoFor(useServerStore((s) => s.serverUrl), probe)

// Asks the selected server for /info again; mounted useServerInfo hooks pick the answer up.
export const refreshServerInfo = () =>
  refreshServerInfoFor(useServerStore.getState().serverUrl, probe)

// Finished workouts that have not reached the server yet. The store never signs anyone out
// and sends through `client` only; this binding names who is signed in and which server the
// app points at, and shows the saved/PR toast when an upload lands after Finish gave up waiting.
export const useWorkoutOutbox = createWorkoutOutbox(storage, {
  send: async (payload) => {
    // Whose it is, asked before the wait: the answer can outlive the sign-in.
    const from = signedInAs()
    const created = await client.workoutAPI.create(payload)
    useLastSets.getState().learn(payload, from, created?.id)
    useBests.getState().changed()
    useWorkoutOutcome.getState().setOutcome({ kind: 'saved', workoutId: created.id, clientId: String(payload.client_id ?? ''), progression: created.progression })
    return created
  },
  probe,
  identity: () => ({ userId: useAuthStore.getState().user?.id ?? null, serverUrl: useServerStore.getState().serverUrl }),
})

// Weigh-ins and food logs saved with no answer from the server: a queue of their own (see
// createLogOutbox). One send per kind; the payload was frozen at save, day included.
// This binding is the only caller of weightAPI.log / foodAPI.log (logSave.guard.test.ts).
export const useLogOutbox = createLogOutbox(storage, {
  send: (entry) => (entry.kind === 'weight.log' ? client.weightAPI.log(entry.payload) : client.foodAPI.log(entry.payload)),
  probe,
  identity: () => ({ userId: useAuthStore.getState().user?.id ?? null, serverUrl: useServerStore.getState().serverUrl }),
})

// Changes to one part of a program or of a finished workout that have not reached the server: kept
// on the phone and tried again with the outboxes.
export const editQueues = createEditQueues({
  storage,
  // Nobody signed in is an owner of its own (0), so a page always has a queue and no one's is it.
  owner: () => ({ user_id: useAuthStore.getState().user?.id ?? 0, server_url: useServerStore.getState().serverUrl }),
  tabs: Platform.OS === 'web',
  kinds: {
    workout: { apply: applyWorkoutField, send: (doc, field) => sendWorkoutField(client.workoutAPI, doc, field) },
    program: { apply: applyProgramField, together: sentTogether, send: (doc, field, more) => sendProgramField(client.programAPI as ProgramEditApi, doc, field, more) },
  },
})
// Deleted from wherever it was: what waited for it goes too.
for (const [kind, api] of [['program', client.programAPI], ['workout', client.workoutAPI]] as const) {
  const remove = api.delete
  api.delete = async (id: number) => {
    const answer = await remove(id)
    await editQueues.remove(kind, id)
    return answer
  }
}

// The one way the app asks the outboxes to try now (triggers, pull-to-refresh, Upload now).
// Safe to call at any time: signed out or empty it returns without a request, and a flush
// already running is shared. Workouts go first, then logs; the result is the workouts' unless
// they had nothing to say, so the backoff reads whichever queue is still failing.
export const flushOutbox = async (manual = false) => {
  if (!useAuthStore.getState().isAuthenticated) return null
  // Settings owe a send or a read of their own. Not awaited: Upload now does not wait on them.
  void useSettingsStore.getState().sync().catch(() => {})
  void useLastSets.getState().sync()
  void useBests.getState().sync()
  const workouts = await useWorkoutOutbox.getState().flush({ manual }).catch(() => null)
  const logs = await useLogOutbox.getState().flush({ manual }).catch(() => null)
  const edited = await editQueues.flush()
  // Finished onboarding not yet saved counts as still failing, so the retries back off.
  if (useSettingsStore.getState().onboardingPending) return { sent: 0, rejected: 0, ...workouts, stopped: workouts?.stopped ?? logs?.stopped ?? ('retry' as const) }
  if (!workouts || !logs) return workouts ?? logs
  if (!edited && !workouts.stopped && !logs.stopped) return { sent: workouts.sent + logs.sent, rejected: workouts.rejected + logs.rejected, stopped: 'retry' as const }
  return {
    sent: workouts.sent + logs.sent,
    rejected: workouts.rejected + logs.rejected,
    stopped: workouts.stopped ?? logs.stopped,
  }
}

// Becoming signed in (login, or the stored session restored) is a trigger of its own.
useAuthStore.subscribe((now, before) => {
  if (now.isAuthenticated && !before.isAuthenticated) void flushOutbox()
})
