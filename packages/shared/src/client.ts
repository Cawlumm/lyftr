import axios, { AxiosInstance } from 'axios'
import type { KeptDoc } from './pro/goals/kept'
import * as types from './types'
import { StorageAdapter, STORAGE_KEYS } from './storage'
import { normalizeServerUrl } from './utils/serverUrl'
import { underWay } from './utils/underWay'
import { networkFailureMessage, type MessageDetail } from './utils/networkError'
import {
  exercisePage, stampFood, stampWeight, stampWorkout, stampWorkoutInfo,
  EXERCISE_HISTORY_LIMIT, FOOD_HISTORY_DAYS, FOOD_SEARCH_LIMIT,
} from './utils/stamp'
import { i18n } from './i18n'
import type { ParseKeys } from 'i18next'

// Every API call lives under this versioned path. `origin` is an absolute server
// origin for a cross-origin backend, or '' for the same-origin reverse proxy (web).
const API_BASE_PATH = '/api/v1'
// Still exported here: web's services/api.ts re-exports it, and un-exporting is part of
// the web adoption slice, not this one. Keeping the surface additive means this can merge
// on its own without a web change riding along.
export const apiUrl = (origin = '') => `${origin}${API_BASE_PATH}`

export interface ServerInfo {
  name: string
  version: string
  // Optional: a backend older than the REGISTRATION feature omits it. Read it through
  // registrationOpen() so "absent" means open rather than closed.
  registration_open?: boolean
  /** Only from the hosted service: it sells no Pro for now. Absent says nothing. */
  shop_closed?: boolean
  // Optional, and the opposite polarity to the field above: read through demoMode() so
  // "absent" means no demo account. Guessing wrong here shows a sign-in button that 401s,
  // whereas guessing wrong on registration only hides a link that would have worked.
  demo_mode?: boolean
  // Optional: absent on a server with no invite code. Read through inviteRequired().
  invite_required?: boolean
  // Optional: both present or both absent, read through termsLinks().
  terms_url?: string
  privacy_url?: string
  // Optional: absent on a server that sends no mail, which has no way to reset a password. 'link': the
  // mail holds a link to a page where the password is set, so no code is typed in the app.
  password_reset?: boolean | 'link'
  // Optional: the providers the server takes a sign-in from. Whether to offer one is the app's to say:
  // only the service a build was made for may ever get a token (docs/guides/sync.md).
  social?: string[]
  // Optional: a backend older than custom exercises omits it and has no create endpoint.
  // Read it through customExercises().
  custom_exercises?: boolean
  // Optional: read through customExercisePhotos(); only an explicit true offers photo upload.
  custom_exercise_photos?: boolean
  // The hosted service keeps photos for the phones of an account (phone/photos.ts).
  phone_photos?: boolean
  // Optional: read through customExerciseMerge(); only an explicit false takes merging away.
  custom_exercise_merge?: boolean
  // Optional: a backend older than exercise history v2 omits it and has no summary/progress
  // endpoints. Read it through exerciseHistory().
  exercise_history?: boolean
  // Optional: read through yearReview(); an older server has no /stats/year endpoint.
  year_review?: boolean
  // Optional: read through dataImport(); an older server has no /import endpoints.
  data_import?: boolean
  // Optional: read through idempotentWorkouts(); an older server stores a replayed create twice.
  workout_client_id?: boolean
  // Optional: read through idempotentLogs(); an older server stores a replayed food log twice.
  log_client_id?: boolean
  // Optional: an older server has only the full program update, none of the one-part requests.
  program_edits?: boolean
  // Optional: an older server has no /stats/progress.
  training_progress?: boolean
  // Optional: an older server has no /food/usual and keeps no own foods.
  usual_food?: boolean
  // Optional: an older server changes a finished workout only as a whole.
  workout_edits?: boolean
  // Optional: an older server ignores plates, food_hidden, weight_hidden and less_motion.
  synced_preferences?: boolean
  // Optional: an older server has no /stats/bests, /workouts/summaries or /programs/:id/rounds.
  best_sets?: boolean
  // Optional: an older server has no /exercises?yours=true and takes one muscle_group only.
  exercise_yours?: boolean
  workout_summaries?: boolean
  program_rounds?: boolean
}

// The server's own words, in the user's language. The server sends a stable `code` beside its
// English `error`; wording for the codes lives in the catalog (errors.api.codes). Null means
// "not ours to say": no code (an older server), a code this build has no wording for, or a
// param we cannot fill. In every such case the caller falls back to the server's sentence, so
// a half-translated message is never shown.
const CODE_ID = /^[A-Z][A-Z0-9_]*$/
// A field is a JSON name, or the dotted path of a nested one (exercises.sets.weight) when a
// body could not be bound; the catalog labels the last segment.
const FIELD_PATH = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/

const codedMessage = (body: any): string | null => {
  const t = i18n.t as (key: string, params?: Record<string, unknown>) => string

  const one = (code: unknown, params: unknown): string | null => {
    if (typeof code !== 'string' || !CODE_ID.test(code)) return null
    const key = `errors.api.codes.${code}`
    if (!i18n.exists(key)) return null
    const values: Record<string, unknown> = {}
    if (params !== null && params !== undefined) {
      if (typeof params !== 'object' || Array.isArray(params)) return null
      Object.assign(values, params)
    }
    if ('field' in values) {
      const field = values.field
      if (typeof field !== 'string' || !FIELD_PATH.test(field)) return null
      const fieldKey = `errors.api.fields.${field.split('.').pop()}`
      if (!i18n.exists(fieldKey)) return null
      values.field = t(fieldKey)
    }
    // `replace` keeps a param named count, lng, ns or context from steering the lookup.
    const text = t(key, { replace: values })
    return text.includes('{{') ? null : text
  }

  if (!body || typeof body !== 'object') return null
  const violations = body.params?.violations
  if (violations !== undefined) {
    if (!Array.isArray(violations) || violations.length === 0) return null
    const parts: string[] = []
    for (const v of violations) {
      const text = one(v?.code, v?.params)
      if (text === null) return null
      parts.push(text)
    }
    return parts.join(' ')
  }
  return one(body.code, body.params)
}

// Turn an axios error into an actionable message. Order: the server's code in our wording,
// then the server's own sentence, then the status, then the caller's fallback. Proxy misconfig (404/405) is
// distinguished from real auth and server errors, so connectivity problems don't
// masquerade as "Registration failed." Response-less failures go to the classifier,
// which separates a blocked-cleartext or untrusted-certificate failure from a genuinely
// unreachable server — they are indistinguishable from the axios error alone.
// Whether the server answered "that is not here" rather than failing to answer.
//
// The difference decides whether a screen may offer Try again. Retrying a row that does
// not exist fails identically every time, so the button is a promise the app cannot keep;
// the way out of a 404 is the escape hatch, not the retry. Anything else — a timeout, a
// 5xx, a dropped connection — may well succeed on a second attempt.
export const isNotFound = (err: any): boolean => err?.response?.status === 404
// The server's stable `code` for a failure, for a screen whose next step depends on which
// refusal it was (a sync refused for a shrunken catalog offers to confirm). Null when there
// was no answer or the answer carried no code.
export const apiErrorCode = (err: any): string | null => {
  const code = err?.response?.data?.code
  return typeof code === 'string' ? code : null
}
const rateLimitWait = (err: any): string | null => {
  const res = err.response
  if (res.status !== 429 || res.data?.code !== 'RATE_LIMITED') return null
  const seconds = Number.parseInt(res.headers?.['retry-after'], 10)
  if (!(seconds > 0)) return null
  return i18n.t('errors.api.rateLimitedWait', { count: Math.ceil(seconds / 60) })
}
export const apiErrorMessage = (err: any, fallback: string, detail: MessageDetail = 'brief'): string => {
  if (err?.response) {
    const waited = rateLimitWait(err)
    if (waited) return waited
    // The server's word for "it did not work" speaks of a server; on the phone there is none.
    if (err.response.phone && err.response.data?.code === 'INTERNAL_ERROR') return i18n.t('errors.phone.failed')
    const coded = codedMessage(err.response.data)
    if (coded) return coded
    const serverError = err.response.data?.error
    if (serverError) return serverError
    const status = err.response.status
    if (status === 404 || status === 405) {
      return i18n.t('errors.api.misconfigured')
    }
    // Ordered ABOVE the HTML sniff on purpose. Every reverse proxy — nginx, Caddy,
    // Traefik — serves its 502 as an HTML page, so sniffing for a document first
    // diagnosed a restarting backend as "check Server settings": wrong, and wrong in the
    // most self-hosted moment there is, when the settings are fine and the stack is
    // mid-upgrade. Status is the stronger signal when we have one.
    if (status === 502 || status === 503 || status === 504) {
      return i18n.t('errors.api.restarting')
    }
    // A reverse proxy answers with its own HTML page when the app behind it is down,
    // restarting, or was never there — the body is a document, not our {"error"} envelope.
    // Other self-hosted clients model this case explicitly because self-hosted setups
    // meet it every time the stack is updated. Falling through to the caller's fallback
    // would report "Couldn't save your workout", hiding an infrastructure problem behind
    // what reads as an app bug.
    const body = err.response.data
    if (typeof body === 'string' && /^\s*<(!doctype|html)/i.test(body)) {
      return i18n.t('errors.api.notApi')
    }
    if (status >= 500) return i18n.t('errors.api.serverError')
    return fallback
  }
  return networkFailureMessage(err, detail)
}

// What a screen keeps in state instead of a sentence: the catalog key and its inputs, plus
// the failure that caused it. The text is made by uiMessage() at render, so a banner that is
// already on screen follows a language switch instead of staying in the language it was
// raised in.
export type UiMessage = {
  key: ParseKeys
  params?: Record<string, unknown>
  cause?: unknown
  detail?: MessageDetail
}

export const uiMessage = (m: UiMessage): string => {
  // The key is checked where the message is written; the union of every key cannot be
  // checked against one params shape here.
  const text = (i18n.t as (key: string, params?: Record<string, unknown>) => string)(m.key, m.params)
  return 'cause' in m ? apiErrorMessage(m.cause, text, m.detail) : text
}

// Probe a server's public /info endpoint to confirm it's reachable and is a Lyftr
// backend. Pass '' for the default/reverse-proxy origin.
export const testServerConnection = async (
  base: string,
): Promise<{ ok: true; info: ServerInfo } | { ok: false; failure: UiMessage }> => {
  try {
    const res = await axios.get<{ data: ServerInfo }>(`${apiUrl(base)}/info`, { timeout: 8000 })
    const info = res.data?.data
    if (!info?.name) {
      return { ok: false, failure: { key: 'server.test.notLyftr' } }
    }
    return { ok: true, info }
  } catch (err) {
    return { ok: false, failure: { key: 'server.test.unreachable', cause: err, detail: 'full' } }
  }
}

const unwrap = <T>(res: { data: { data: T } }) => res.data.data

// The short list with each exercise's facts put back in its rows. A whole list passes as it is.
const wholeRows = (list: types.Workout[] | types.ShortWorkouts): types.Workout[] => {
  if (!list || !('workouts' in list)) return list
  const facts = new Map(list.exercises.map((e) => [e.id, e]))
  return list.workouts.map((w) => ({
    ...w, exercises: (w.exercises ?? []).map((we) => ({ ...we, exercise: facts.get(we.exercise_id) })),
  })) as types.Workout[]
}

// The bound every ordinary request shares, INCLUDING the token refresh below. Named
// rather than inlined because the refresh is issued on the bare `axios` export (using
// `api` would recurse straight back into the interceptor that calls it), and a bare
// axios call silently inherits axios's own default of `timeout: 0` — wait forever.
// That gap is #145: a request 401s, the refresh goes out over gym wifi that has just
// stopped forwarding, and nothing ever settles it. The caller's promise stays pending,
// so a button gated on `saving` is disabled for the rest of the process's life while the
// app around it keeps rendering — which is exactly "action buttons stop responding …
// requires a full app restart".
const REQUEST_TIMEOUT = 20000
const LOGOUT_TIMEOUT = 5000
const REACHABLE_DEBOUNCE_MS = 5000

// Was the session actually revoked, or did we just not hear back? Only the server can
// answer that, and only 400/401/403 are it answering: the refresh token is missing,
// malformed, expired, or superseded. A timeout, a dropped connection, a 5xx, a proxy's
// 502/504 — those are silence, and silence is not a verdict. Signing out on silence
// would end a session, and with it an in-progress workout, every time someone walks past
// a dead spot in their gym's wifi. Verified: before this, restoring connectivity after a
// hung refresh dropped a live workout straight to the login screen.
//
// Other self-hosted clients draw the same line for pure network errors (the session stays intact
// so offline use continues to work) but put 5xx on the revoked side, clearing on any non-200.
// We deliberately keep 5xx here, because both these
// apps talk to a box the user owns: `docker compose up -d` to update the backend means a
// reverse proxy answering 502 for a few seconds, and that must not sign someone out
// mid-workout. A genuinely dead refresh token still 401s, so nothing is left hanging.
const sessionWasRevoked = (err: any): boolean => {
  const status = err?.response?.status
  return status === 400 || status === 401 || status === 403
}

export type OutboxVerdict = 'retry' | 'auth' | 'rejected' | 'gone' | 'lapsed'

// What a failed upload of a queued workout means for the entry. Only our own server's
// `{error, code}` envelope is a refusal of THIS workout; anything else, a proxy's 404, a
// gateway's 4xx page, silence, is the path to the server failing, and the entry stays
// pending. Three coded answers are not refusals:
//   410 (WORKOUT_DELETED, ENTRY_DELETED): the entry was saved and then deleted, so it is done.
//   402 (the plan has ended): `lapsed`. The server will take the entry once the person
//       renews, so it is kept pending and the pass stops; a proxy's 402 page is `retry`.
//   401: the interceptor already tried the refresh, so the entry is kept and flushing
//       stops, but nothing here signs anyone out.
// A success never gets here.
export const outboxVerdict = (err: any): OutboxVerdict => {
  const status = err?.response?.status
  if (typeof status !== 'number') return 'retry'
  if (status === 401) return 'auth'
  if (status === 408 || status === 429 || status >= 500) return 'retry'
  const body = err.response.data
  const ours = status >= 400 && typeof body?.error === 'string' && typeof body?.code === 'string'
  if (!ours) return 'retry'
  if (status === 402) return 'lapsed'
  // The server saved this entry before and it has since been deleted (WORKOUT_DELETED,
  // ENTRY_DELETED): done, not refused.
  return status === 410 ? 'gone' : 'rejected'
}

// The writes that change what was logged.
const CHANGES_HISTORY = /^\/(workouts(\/\d+(\/(exercises\/\d+\/)?sets(\/\d+)?)?)?|import|exercises\/\d+\/merge)$/

// Build a fully-wired API client bound to a platform storage adapter. All token
// reads/writes and the base-URL resolution go through `storage`, so the same code
// runs on web (localStorage) and mobile (SecureStore/AsyncStorage).
// The endpoints whose answers hold text in the reader's language: exercise names, the
// names inside workouts, programs and the year recap, and Open Food Facts product names. Listing them
// here keeps `locale` off every other request, so a URL a test or proxy matches on is
// the one the API method wrote.
// /exercises/last-sets is numbers only.
const LOCALIZED_PATH = /^\/(exercises(?!\/last-sets)|workouts|programs|stats\/(year|progress|bests)|food\/(search|barcode))(\/|$)/

export function createClient(
  storage: StorageAdapter,
  opts: {
    // Called after a token refresh fails — the session is dead. Web passes a
    // `location.href = '/login'`; mobile passes `router.replace('/login')`.
    onAuthFailure?: () => void
    // Optional hard override of the base URL (web passes import.meta.env.VITE_API_URL).
    // When set, the stored server_url is ignored.
    baseUrlOverride?: string
    // Where requests go when the user has saved no server of their own. It must be the
    // same value the server store was given, or the store and the client would name
    // different backends.
    defaultServerUrl?: string
    // The public demo, used while the server store says the app is on it. Same value as the store's.
    demoUrl?: string
    // Called after a request the server answered with success, at most once per
    // REACHABLE_DEBOUNCE_MS: the cue that the server is there, so queued work can try again.
    onReachable?: () => void
    // Called with what came with a session that this client renewed by itself or for a new password or
    // address. A sign-in's answer goes to whoever asked for it.
    onSession?: (grant: types.Grant) => void
    // Called after the server accepted a change to the logged workouts: saved, edited, deleted,
    // imported or moved by an exercise merge. An edit or delete names its workout.
    onHistoryChanged?: (workoutId?: number) => void
    // The language exercise names should come back in. Resolved per request, like the
    // server URL, so a language switch applies to the next call. Nothing is sent when it
    // yields nothing, and the backend answers in English then.
    // Only the calls that answer with localized text carry it (LOCALIZED_PATH); every
    // other URL stays exactly as its API method wrote it.
    getLocale?: () => string | null | undefined | Promise<string | null | undefined>
  } = {},
) {
  // Resolved per-request so a "Server settings" change takes effect immediately.
  const resolveAPIBase = async (): Promise<string> => {
    if (opts.baseUrlOverride) return opts.baseUrlOverride
    // Both reads are asked for at once, so a call made just before the demo is left still goes to it.
    const [demo, stored] = await Promise.all([
      opts.demoUrl ? storage.get(STORAGE_KEYS.demo) : null,
      storage.get(STORAGE_KEYS.serverUrl),
    ])
    if (demo) return apiUrl(opts.demoUrl)
    const base = (stored ? normalizeServerUrl(stored) : '') || opts.defaultServerUrl || ''
    return apiUrl(base)
  }

  // Without an explicit timeout axios waits forever (default 0), so a silently dropped or
  // policy-blocked request hangs the UI instead of surfacing an error. A timeout is the
  // floor, not the whole answer — see BULK_TIMEOUT below for where one global value breaks.
  //
  // 20s rather than the 5s often quoted for web: the server here is someone's home box,
  // possibly a Pi waking a cold SQLite cache over wifi, and a false timeout is worse than a
  // slow response — it sends a self-hoster debugging a server that is actually fine, which
  // is the failure mode this whole change exists to stop. The /info probe in
  // testServerConnection stays at 8s because there the whole point is to fail fast.
  const api: AxiosInstance = axios.create({
    headers: { 'Content-Type': 'application/json' },
    timeout: REQUEST_TIMEOUT,
  })

  api.interceptors.request.use(async (config) => {
    config.baseURL = config.baseURL ?? (await resolveAPIBase())
    const token = await storage.get(STORAGE_KEYS.access)
    if (token) config.headers.Authorization = `Bearer ${token}`
    const locale = await opts.getLocale?.()
    if (locale && LOCALIZED_PATH.test(config.url ?? '')) config.params = { ...config.params, locale }
    return config
  })

  // Single-flight. A screen that mounts and fires five reads gets five 401s at once, and
  // without this each one opens its own refresh: five round-trips where one would do, five
  // rotations of a token the server invalidates as it reissues it, and last-writer-wins
  // over the storage key. On the network this bug is actually about, it is also five
  // separate REQUEST_TIMEOUT waits. Sharing one in-flight promise is the usual fix
  // (`refreshInFlight ??= run().finally(...)`), and it is what the axios
  // ecosystem's isRefreshing-flag-plus-queue recipe reduces to once the queue is a promise.
  let refreshInFlight: Promise<string> | null = null

  const refreshSession = async (): Promise<string> => {
    const refreshToken = await storage.get(STORAGE_KEYS.refresh)
    const base = await resolveAPIBase()
    const res = await axios.post(
      `${base}/auth/refresh`,
      { refresh_token: refreshToken },
      { timeout: REQUEST_TIMEOUT },
    )
    const newToken = res.data.data.token
    await storage.set(STORAGE_KEYS.access, newToken)
    if (res.data.data.refresh_token) {
      await storage.set(STORAGE_KEYS.refresh, res.data.data.refresh_token)
    }
    opts.onSession?.(res.data.data)
    return newToken
  }

  const refreshOnce = (): Promise<string> => {
    refreshInFlight ??= underWay(refreshSession()).finally(() => { refreshInFlight = null })
    return refreshInFlight
  }

  // A password or email change makes the server reject every token minted before it, and the
  // device that made the change stores its replacement pair only a moment after the server
  // commits. A request already in flight carries the old access token, so it can 401 into
  // that gap — and a refresh from there would present the old refresh token, fail the same
  // check, and sign out the very device the change was meant to keep signed in. If storage
  // already holds a different access token than the one the request carried, the session
  // moved on under it: retry with that token instead of treating the 401 as a revocation.
  const newerAccessToken = async (sent: unknown): Promise<string | null> => {
    const stored = await storage.get(STORAGE_KEYS.access)
    return stored && sent !== `Bearer ${stored}` ? stored : null
  }

  let lastReachable = 0
  api.interceptors.response.use(
    (response) => {
      const { method, url = '' } = response.config ?? {}
      if (opts.onHistoryChanged && method !== 'get' && CHANGES_HISTORY.test(url)) {
        const touched = /^\/workouts\/(\d+)/.exec(url)
        try { opts.onHistoryChanged(touched ? Number(touched[1]) : undefined) } catch { /* as below */ }
      }
      const now = Date.now()
      if (opts.onReachable && now - lastReachable >= REACHABLE_DEBOUNCE_MS) {
        lastReachable = now
        try { opts.onReachable() } catch { /* a listener's failure is not the request's */ }
      }
      return response
    },
    async (error) => {
      const original = error.config
      // A 401 from an endpoint that checks a password in its body is a credential
      // error, not an expired session — let the page show it instead of
      // refreshing/redirecting. /me/password and /me/email belong here for the same reason
      // /auth/login does: it answers "that password is wrong", and refreshing would
      // retry, fail again, and sign the user out over a typo.
      const url = original?.url || ''
      // DELETE /me is the same kind of call: it answers 401 for a wrong password.
      const isAccountDelete = String(original?.method).toLowerCase() === 'delete' && /\/me$/.test(url.split('?')[0])
      // Unless the server says that the session is what it refused: it had not looked at the password then,
      // and without a new token no try would ever get further.
      const sessionRefused = !url.includes('/auth/') && ['SESSION_INVALID', 'SESSION_EXPIRED'].includes(error.response?.data?.code)
      const isCredentialCheck = !sessionRefused && (url.includes('/auth/') || url.includes('/me/password') || url.includes('/me/email') || isAccountDelete)
      if (error.response?.status === 401 && !original._retry && !isCredentialCheck) {
        original._retry = true
        const sent = original.headers?.Authorization
        const caughtUp = await newerAccessToken(sent)
        if (caughtUp) {
          original.headers.Authorization = `Bearer ${caughtUp}`
          return api(original)
        }
        try {
          // Set the header from the token this call returns rather than letting the
          // request interceptor re-read storage: a queued retry that reads storage can
          // pick up a token a later rotation has already replaced.
          const newToken = await refreshOnce()
          original.headers.Authorization = `Bearer ${newToken}`
          return api(original)
        } catch (refreshError) {
          const late = sessionWasRevoked(refreshError) ? await newerAccessToken(sent) : null
          if (late) {
            original.headers.Authorization = `Bearer ${late}`
            return api(original)
          }
          if (sessionWasRevoked(refreshError)) {
            await storage.remove(STORAGE_KEYS.access)
            await storage.remove(STORAGE_KEYS.refresh)
            await storage.remove(STORAGE_KEYS.user)
            opts.onAuthFailure?.()
          } else {
            // Silence leaves the session alone — and the caller hears about the silence,
            // not about the 401 that started this. Rejecting with the original error made
            // a screen show the server's "invalid or expired token", which reads as "your
            // login is broken" when the session is fine and the phone simply could not
            // reach the server. The refresh error routes through networkFailureMessage to
            // "the server didn't respond in time", which is both true and actionable.
            return Promise.reject(refreshError)
          }
        }
      }
      return Promise.reject(error)
    },
  )

  const authAPI = {
    login:    (data: types.LoginRequest)    => api.post<{ data: types.AuthResponse }>('/auth/login', data).then(unwrap),
    register: (data: types.RegisterRequest) => api.post<{ data: types.AuthResponse }>('/auth/register', data).then(unwrap),
    social: (data: types.SocialSignInRequest) => api.post<{ data: types.AuthResponse }>('/auth/social', data).then(unwrap),
    // Only on a server whose /info says password_reset. The answer never tells whether the address has
    // an account, and a reset signs nobody in.
    // lang: the language of the mail, where the server can choose it.
    forgotPassword: (email: string, lang?: string) => api.post('/auth/password/forgot', { email, lang }).then(() => {}),
    resetPassword: (data: { email: string; code: string; new_password: string }) => api.post('/auth/password/reset', data).then(() => {}),
    // Tells the server to retire this device's refresh token. Its own short timeout: it is
    // best-effort, and the caller must not wait on a dead network to finish signing out.
    // It sits under /auth/, so a failure here never goes through the refresh interceptor.
    // The server is read as the call is made, not when the request leaves: sign-out is fired
    // and not awaited, and the app may point at another server a moment later (the Settings
    // switch). A refresh token must only ever be shown to the server that issued it.
    logout: async (refreshToken: string) => {
      const baseURL = await resolveAPIBase()
      return api.post('/auth/logout', { refresh_token: refreshToken }, { baseURL, timeout: LOGOUT_TIMEOUT })
    },
  }

  const exportAPI = {
    // The body as text, exactly as the server wrote it: axios would otherwise parse the JSON
    // export and hand back an object that would have to be written out again. A failure is
    // still parsed, so apiErrorMessage can read its code.
    download: (format: 'json' | 'csv') =>
      api.get<string>('/export', {
        params: { format },
        timeout: EXPORT_TIMEOUT,
        responseType: 'text',
        transformResponse: [(body: unknown, _headers: unknown, status?: number) => {
          if (status === undefined || (status >= 200 && status < 300) || typeof body !== 'string') return body
          try { return JSON.parse(body) } catch { return body }
        }],
      }).then((r) => r.data),
  }

  // An import parses, matches and writes years of history in one request: ~9 s alone and ~40 s
  // beside other traffic for a large file. A timed-out import may still finish on the server;
  // running it again is safe because workouts already imported are skipped.
  const IMPORT_TIMEOUT = 180000
  // A preview only parses and matches (the server answers in seconds) and writes nothing, so a
  // dead connection should say so within a minute, not three.
  const PREVIEW_TIMEOUT = 60000

  // `part` is the FormData file part: a File on web, a { uri, name, type } descriptor on React
  // Native. Options ride as one JSON field, and only when there are any. No Content-Type is
  // set by hand beyond multipart/form-data, for the reason given at uploadPhoto.
  const importForm = (part: unknown, options?: types.ImportOptions) => {
    const form = new FormData()
    form.append('file', part as Blob)
    if (options && Object.keys(options).length > 0) form.append('options', JSON.stringify(options))
    return form
  }
  const importConfig = (timeout: number) => ({ timeout, headers: { 'Content-Type': 'multipart/form-data' } })

  const importAPI = {
    preview: (part: unknown, options?: types.ImportOptions) =>
      api.post<{ data: types.ImportPreview }>('/import/preview', importForm(part, options), importConfig(PREVIEW_TIMEOUT)).then(unwrap),
    run: (part: unknown, options: types.ImportOptions) =>
      api.post<{ data: types.ImportResult }>('/import', importForm(part, options), importConfig(IMPORT_TIMEOUT)).then(unwrap),
  }

  const userAPI = {
    me:             () => api.get<{ data: types.User }>('/me').then(unwrap),
    getSettings:    () => api.get<{ data: types.UserSettings }>('/settings').then(unwrap),
    updateSettings: (data: types.UserSettingsPatch) => api.put<{ data: types.UserSettings }>('/settings', data).then(unwrap),
    // The password rides in the body (axios sends `data` on DELETE) because the server
    // re-checks it before destroying the account, as it does for a password or email change.
    deleteAccount: (proof: string | types.AccountProof) =>
      api.delete<{ data?: { deleted?: boolean; apple_revoked?: boolean } }>('/me', { data: typeof proof === 'string' ? { current_password: proof } : proof }).then((r) => r.data?.data ?? {}),
    signInMethods: () => api.get<{ data: types.SignInMethods }>('/me/sign-in').then(unwrap),
    // What comes with a session, without a new one.
    grant: () => api.get<{ data: types.Grant }>('/me/grant').then(unwrap),
    // Persisting the returned pair is not optional, for either of these. The change bumps
    // the account's token version, which invalidates every token minted before it, this
    // device's included, so skipping this would sign the user out of the very session that
    // made the change — at the next refresh, minutes later, with nothing on screen to
    // connect it to what they did. Returns the updated user for the caller's store.
    changeEmail: async (data: types.ChangeEmailRequest) => {
      const res = await api.put<{ data: types.AuthResponse }>('/me/email', data)
      const { token, refresh_token, user } = res.data.data
      await storage.set(STORAGE_KEYS.access, token)
      await storage.set(STORAGE_KEYS.refresh, refresh_token)
      opts.onSession?.(res.data.data)
      return user
    },
    changePassword: async (data: types.ChangePasswordRequest) => {
      const res = await api.put<{ data: types.TokenPair }>('/me/password', data)
      const pair = res.data.data
      await storage.set(STORAGE_KEYS.access, pair.token)
      await storage.set(STORAGE_KEYS.refresh, pair.refresh_token)
      opts.onSession?.(pair)
    },
  }

  const workoutAPI = {
    // Workouts as a list draws them, newest first, by their own day; 50 unless `limit` (to 400).
    // For the next page send `before_id` and `before`, the last one's id and day.
    summaries: (params?: { from?: string; to?: string; q?: string; before?: string; before_id?: number; limit?: number; offset?: number }) =>
      api.get<{ data: types.WorkoutSummary[] }>('/workouts/summaries', { params, ...listTimeout(params?.limit) }).then(unwrap),
    summary: (id: number) => api.get<{ data: types.WorkoutSummary }>(`/workouts/${id}/summary`).then(unwrap),
    // One part of a finished workout at a time; two changes to one field leave the later one.
    // Moving it (`started_at`) records this device's offset unless the offset is named.
    updateInfo: (id: number, data: types.UpdateWorkoutInfoRequest) =>
      api.patch<{ data: Omit<types.Workout, 'exercises'> }>(`/workouts/${id}`, stampWorkoutInfo(data)).then(unwrap),
    addSet: (id: number, workoutExerciseId: number, data: types.AddWorkoutSetRequest) =>
      api.post<{ data: types.WorkoutSets }>(`/workouts/${id}/exercises/${workoutExerciseId}/sets`, data).then(unwrap),
    updateSet: (id: number, setId: number, data: types.UpdateWorkoutSetRequest) =>
      api.patch<{ data: types.WorkoutSets }>(`/workouts/${id}/sets/${setId}`, data).then(unwrap),
    removeSet: (id: number, setId: number) => api.delete<{ data: types.WorkoutSets }>(`/workouts/${id}/sets/${setId}`).then(unwrap),
    // `short`: up to that many (1,000), with only what training is counted from: no notes, duration
    // or pictures. A server from before it answers `limit` whole ones, so send both.
    list:   (params?: { limit?: number; offset?: number; q?: string; short?: number }) =>
      api.get<{ data: types.Workout[] | types.ShortWorkouts }>('/workouts', { params, ...listTimeout(params?.limit) }).then(unwrap).then(wholeRows),
    get:    (id: number) => api.get<{ data: types.Workout }>(`/workouts/${id}`).then(unwrap),
    // A workout keeps its instant and records the offset it happened at, rather than
    // flattening to a day like the diary does — duration and ordering need the moment.
    // Same rule as update: a caller that names the offset (a queued workout replaying the
    // one captured at the gym) is taken at its word.
    create: (data: any) => api.post<{ data: types.Workout }>('/workouts', stampWorkout(data)).then(unwrap),
    // The offset must describe the instant being sent, so it is stamped only when the
    // caller derived that instant here and now. Keyed on whether the caller mentioned the
    // field at all, not on its value: the mobile edit screen re-picks the date through
    // dayToInstant in this zone and omits the offset, so it gets this device's. A caller
    // that resends the timestamp it loaded names the field and is taken at its word —
    // including when the value is undefined because the row predates the column. Stamping
    // there would claim the workout happened where the editing happened; leaving it unset
    // lets the server fall back to the account zone, which is at least a stored answer
    // rather than wherever someone opened the form.
    update: (id: number, data: any) => api.put<{ data: types.Workout }>(`/workouts/${id}`, stampWorkout(data)).then(unwrap),
    delete: (id: number): Promise<unknown> => api.delete(`/workouts/${id}`),
  }

  // axios maps `timeout` to xhr.timeout, which bounds the WHOLE request, not just the
  // connect — so a large body on a slow link trips the global 20s even though nothing is
  // wrong. The seeded exercise list measures ~820 KB, which needs roughly 33s at 200 kbps;
  // every other endpoint returns a few KB. It's fetched once and cached below, so the
  // longer bound costs nothing and removes the one place the global value is too tight.
  const BULK_TIMEOUT = 60000

  // The exercise re-seed fetches and writes the entire upstream library. Web's client
  // had no timeout at all before this, so the button simply waited; 20s would turn a
  // working re-seed into a reported failure.
  const SYNC_TIMEOUT = 120000

  // A photo upload is a few hundred KB after the app downsizes it, but over a phone's slow
  // upstream that outlasts the global 20s without anything being wrong.
  const UPLOAD_TIMEOUT = 60000

  // An export reads the whole account and streams it back: tens of MB for years of history,
  // which a phone on a slow link needs longer for than the global 20s. Still bounded, so a
  // dropped connection settles and the button comes back.
  const EXPORT_TIMEOUT = 120000

  // A request that asks for many rows gets the bulk bound instead of the global 20s.
  // Progress pulls 100 workouts at a time with their exercises and sets, and the weight page
  // pulls up to 1000 logs — both are megabyte-scale on a full account and neither is a
  // "something is wrong" case at 20s on a home server. Small paginated reads (the
  // default limit is 20) keep the tight bound, which is where a hang really does mean
  // a dropped request.
  const listTimeout = (limit?: number) => ((limit ?? 0) > 50 ? { timeout: BULK_TIMEOUT } : undefined)

  const exerciseAPI = {
    // "Last time" for every exercise the user has logged.
    lastSets: () => api.get<{ data: types.LastSetsAnswer }>('/exercises/last-sets').then(unwrap),
    // Every call goes to the server, which searches its copy of the catalog and returns one
    // page. There is deliberately no client-side catalog here: the previous version
    // fetched all ~873 rows once and filtered them in memory, which made every app
    // instance a copy of a database it does not own and put the whole catalog behind
    // one slow request before the picker could show anything. Paging keeps the first
    // screen fast and the memory flat, and lets the server's own cache do the work —
    // it holds upstream responses for five minutes, so a repeated search costs it
    // nothing.
    list: (params?: {
      q?: string
      muscle_group?: string
      category?: string
      equipment?: string
      limit?: number
      page?: number
      // Only the signed-in user's own exercises, from the server's own table. Without it
      // the list is the catalog alone, so the two are fetched and shown apart.
      mine?: boolean
      // What the user has logged or made, the last logged first (ServerInfo.exercise_yours).
      yours?: boolean
    }) => {
      const { mine, yours, ...rest } = params ?? {}
      return api.get<{ data: types.Exercise[] }>('/exercises', {
        // One screenful and change (EXERCISE_PAGE_SIZE): the first page of the picker arrives in
        // one round trip, and scrolling does not fetch constantly. The server caps a page at 100.
        params: exercisePage({ ...rest, ...(mine ? { mine: 'true' } : {}), ...(yours ? { yours: 'true' } : {}) }),
        ...listTimeout(params?.limit),
      }).then(unwrap)
    },
    get: (id: number) => api.get<{ data: types.Exercise }>(`/exercises/${id}`).then(unwrap),
    create: (input: types.CustomExerciseInput) => api.post<{ data: types.Exercise }>('/exercises', input).then(unwrap),
    update: (id: number, input: types.CustomExerciseInput) => api.put<{ data: types.Exercise }>(`/exercises/${id}`, input).then(unwrap),
    archive: (id: number) => api.post<{ data: types.Exercise }>(`/exercises/${id}/archive`).then(unwrap),
    unarchive: (id: number) => api.post<{ data: types.Exercise }>(`/exercises/${id}/unarchive`).then(unwrap),
    usage: (id: number, into?: number) =>
      api.get<{ data: types.ExerciseUsage }>(`/exercises/${id}/usage`, into ? { params: { into } } : undefined).then(unwrap),
    getSummary: (id: number) => api.get<{ data: types.ExerciseSummary }>(`/exercises/${id}/summary`).then(unwrap),
    // days omitted = all of it, which the server buckets to weeks or months when long.
    getProgress: (id: number, days?: number) =>
      api.get<{ data: types.ExerciseProgress }>(`/exercises/${id}/progress`, days === undefined ? undefined : { params: { days } }).then(unwrap),
    getWorkouts: (id: number, offset: number, limit: number) =>
      api.get<{ data: types.ExerciseWorkoutEntry[] }>(`/exercises/${id}/workouts`, { params: { offset, limit } }).then(unwrap),
    // Moves the signed-in user's workout and program rows from id to intoId and archives id. Final.
    merge: (id: number, intoId: number) => api.post<{ data: types.ExerciseMergeResult }>(`/exercises/${id}/merge`, { into_id: intoId }).then(unwrap),
    // `file` is the FormData part: a Blob on web, a { uri, name, type } descriptor on React Native.
    // No Content-Type is set: axios hands FormData to the transport, which adds the multipart boundary.
    uploadPhoto: (id: number, file: unknown) => {
      const form = new FormData()
      form.append('photo', file as Blob)
      // The instance defaults to JSON, and axios serialises FormData to JSON under that header
      // (the server then sees no photo part). multipart/form-data keeps it a form; the browser
      // and RN's XHR add the boundary themselves.
      return api.put<{ data: types.Exercise }>(`/exercises/${id}/photo`, form, {
        timeout: UPLOAD_TIMEOUT,
        headers: { 'Content-Type': 'multipart/form-data' },
      }).then(unwrap)
    },
    // The signed-in user's own tracking type for a catalog exercise; a custom one is changed
    // through its form and the server answers 400.
    setTrackingType: (id: number, trackingType: string) =>
      api.put<{ data: types.Exercise }>(`/exercises/${id}/tracking-type`, { tracking_type: trackingType }).then(unwrap),
    clearTrackingType: (id: number) => api.delete<{ data: types.Exercise }>(`/exercises/${id}/tracking-type`).then(unwrap),
    deletePhoto: (id: number) => api.delete<{ data: types.Exercise }>(`/exercises/${id}/photo`).then(unwrap),
    // The route needs the bearer token, so an <Image uri> cannot fetch it; the caller turns the Blob
    // into a data URI. photoId is the cache buster: it changes whenever the picture does.
    // On the phone the answer is the address of its own file.
    photo: (id: number, size: 'thumb' | 'full', photoId: string): Promise<Blob | string> =>
      api.get<Blob>(`/exercises/${id}/photo`, { params: { size, v: photoId }, responseType: 'blob' }).then((r) => r.data),
    getPRs: (id: number) => api.get<{ data: types.PersonalRecord }>(`/exercises/${id}/prs`).then(unwrap),
    getHistory: (id: number, limit = EXERCISE_HISTORY_LIMIT) => api.get<{ data: types.ExerciseHistoryPoint[] }>(`/exercises/${id}/history`, { params: { limit } }).then(unwrap),
    // The server fills its catalog from its built-in list at start, or daily from an operator's own
    // copy; these two report its size and run that pass now.
    cacheStatus: () => api.get<{ data: types.ExerciseCacheStatus }>('/admin/seed-status').then(unwrap),
    // Runs the full catalog pass now: imports every upstream exercise and refreshes every
    // language. On a cold server that runs past the
    // global 20s — the button is an explicit admin action the user waits on, so it gets
    // its own bound. A timeout here would report failure for work that goes on to finish.
    // confirmRemovals accepts one pass in which the catalog lists under half of what is held,
    // after the server refused it with EXERCISE_CATALOG_SHRANK.
    refreshCache: (opts?: { confirmRemovals?: boolean }) => api.post<{ data: { refreshed: number } }>('/admin/sync-exercises', undefined, {
      timeout: SYNC_TIMEOUT,
      params: opts?.confirmRemovals ? { confirm_removals: 'true' } : undefined,
    }).then(unwrap),
  }

  type Change = { data: types.ProgramChange }

  const programAPI = {
    // A program's rounds, newest first; 12 unless `limit` (to 52).
    rounds: (id: number, params?: { limit?: number; offset?: number }) =>
      api.get<{ data: types.ProgramRounds }>(`/programs/${id}/rounds`, { params }).then(unwrap),
    list:   (params?: { limit?: number; offset?: number; q?: string }) => api.get<{ data: types.Program[] }>('/programs', { params }).then(unwrap),
    get:    (id: number) => api.get<{ data: types.Program }>(`/programs/${id}`).then(unwrap),
    create: (data: any) => api.post<{ data: types.Program }>('/programs', data).then(unwrap),
    update: (id: number, data: any) => api.put<{ data: types.Program }>(`/programs/${id}`, data).then(unwrap),
    delete: (id: number): Promise<unknown> => api.delete(`/programs/${id}`),
    // Onboarding's starter plan, built server-side from the answers. Idempotent per client_id:
    // 201 the first time, 200 with the same program on a replay; both resolve to the Program.
    createStarter: (data: types.StarterPlanRequest) => api.post<{ data: types.Program }>('/programs/starter', data).then(unwrap),
    // Accept/dismiss staged auto-progression suggestions (#40); returns the updated program.
    resolveSuggestions: (id: number, data: { accept: number[]; dismiss: number[] }) =>
      api.post<{ data: types.Program }>(`/programs/${id}/suggestions/resolve`, data).then(unwrap),

    // One part of a program at a time. Every id not named keeps its value, and every call answers
    // a ProgramChange: apply `days` by id, keep `day_ids`' order. Send one row's changes one at a
    // time, in the order made: two writes to the same field leave whichever arrives last.
    updateInfo: (id: number, data: { name?: string; notes?: string }) =>
      api.patch<Change>(`/programs/${id}`, data).then(unwrap),
    orderDays: (id: number, ids: number[]) => api.put<Change>(`/programs/${id}/day-order`, { ids }).then(unwrap),
    addDay: (id: number, data: types.AddProgramDayRequest) => api.post<Change>(`/programs/${id}/days`, data).then(unwrap),
    updateDay: (id: number, dayId: number, data: { name?: string; is_rest_day?: boolean }) =>
      api.patch<Change>(`/programs/${id}/days/${dayId}`, data).then(unwrap),
    // Removing keeps the day, or the exercise, for 30 days: restore gives back the same ids, its
    // place, superset and waiting suggestions. (A rest day is undone with updateDay.)
    removeDay: (id: number, dayId: number) => api.delete<Change>(`/programs/${id}/days/${dayId}`).then(unwrap),
    restoreDay: (id: number, dayId: number) => api.post<Change>(`/programs/${id}/days/${dayId}/restore`).then(unwrap),
    addExercises: (id: number, dayId: number, data: types.AddProgramExercisesRequest) =>
      api.post<Change>(`/programs/${id}/days/${dayId}/exercises`, data).then(unwrap),
    updateExercise: (id: number, dayId: number, rowId: number, data: types.UpdateProgramExerciseRequest) =>
      api.patch<Change>(`/programs/${id}/days/${dayId}/exercises/${rowId}`, data).then(unwrap),
    removeExercise: (id: number, dayId: number, rowId: number) =>
      api.delete<Change>(`/programs/${id}/days/${dayId}/exercises/${rowId}`).then(unwrap),
    restoreExercise: (id: number, dayId: number, rowId: number) =>
      api.post<Change>(`/programs/${id}/days/${dayId}/exercises/${rowId}/restore`).then(unwrap),
    // The day's order and supersets together: null means on its own.
    orderExercises: (id: number, dayId: number, exercises: { id: number; superset_group: number | null }[]) =>
      api.put<Change>(`/programs/${id}/days/${dayId}/order`, { exercises }).then(unwrap),
  }

  const weightAPI = {
    list:   (params?: { limit?: number; offset?: number; from?: string; to?: string }) =>
      api.get<{ data: types.WeightLog[] }>('/weight', { params, ...listTimeout(params?.limit) }).then(unwrap),
    get:    (id: number) => api.get<{ data: types.WeightLog }>(`/weight/${id}`).then(unwrap),
    log:    (data: { weight: number; notes?: string; logged_at?: string; logged_on?: string; client_id?: string }) =>
      api.post<{ data: types.WeightLog }>('/weight', stampWeight(data)).then(unwrap),
    update: (id: number, data: { weight: number; notes?: string; logged_at?: string }) =>
      api.patch<{ data: types.WeightLog }>(`/weight/${id}`, stampWeight(data)).then(unwrap),
    delete: (id: number): Promise<unknown> => api.delete(`/weight/${id}`),
    stats:  () => api.get<{ data: types.WeightStats }>('/weight/stats').then(unwrap),
  }

  const statsAPI = {
    // The best set really lifted for every exercise, around `date` (the device's today). Says
    // whose it is, to be kept on the phone as "last time" is.
    bests: (date?: string) => api.get<{ data: types.BestsAnswer }>('/stats/bests', { params: date ? { date } : undefined }).then(unwrap),
    // Totals per week and the most-done lifts for the last year. `date` is the device's today.
    progress: (date?: string) => api.get<{ data: types.TrainingProgress }>('/stats/progress', { params: date ? { date } : undefined }).then(unwrap),
    year: (year?: number) =>
      api.get<{ data: types.YearReview }>('/stats/year', { params: year === undefined ? undefined : { year } }).then(unwrap),
  }

  const foodAPI = {
    // What is usually eaten at this hour, yesterday's entries and own foods, in one answer to keep.
    usual:     (date?: string, hour?: number) => api.get<{ data: types.UsualFoodAnswer }>('/food/usual', { params: { date, hour } }).then(unwrap),
    deleteOwn: (id: number): Promise<unknown> => api.delete(`/food/own/${id}`),
    list:    (date?: string) => api.get<{ data: types.FoodLog[] }>('/food', { params: { date } }).then(unwrap),
    log:     (data: any) => api.post<{ data: types.FoodLog }>('/food', stampFood(data)).then(unwrap),
    get:     (id: number) => api.get<{ data: types.FoodLog }>(`/food/${id}`).then(unwrap),
    update:  (id: number, data: any) => api.patch<{ data: types.FoodLog }>(`/food/${id}`, stampFood(data)).then(unwrap),
    delete:  (id: number): Promise<unknown> => api.delete(`/food/${id}`),
    stats:   (date?: string) => api.get<{ data: types.DailyStats }>('/food/stats', { params: { date } }).then(unwrap),
    history: (days = FOOD_HISTORY_DAYS) => api.get<{ data: types.FoodHistoryPoint[] }>('/food/history', { params: { days } }).then(unwrap),
    search:  (q: string, limit = FOOD_SEARCH_LIMIT) => api.get<{ data: types.FoodSearchResult[] }>('/food/search', { params: { q, limit } }).then(unwrap),
    barcode: (code: string) => api.get<{ data: types.FoodSearchResult }>(`/food/barcode/${code}`).then(unwrap),
  }

  const savedFoodsAPI = {
    list:   () => api.get<{ data: types.SavedFood[] }>('/food/saved').then(unwrap),
    create: (data: any) => api.post<{ data: types.SavedFood }>('/food/saved', data).then(unwrap),
    delete: (id: number): Promise<unknown> => api.delete(`/food/saved/${id}`),
  }

  // What Pro keeps with the account, stored unread. An older server has no such page and answers 404.
  const keptAPI = {
    list: (kind: KeptDoc['kind']) => api.get<{ data: KeptDoc[] }>('/kept', { params: { kind } }).then(unwrap),
    /** `ignored`: the documents a later write stands over, which were not taken. */
    put: (documents: KeptDoc[]) => api.put<{ data: { ignored?: string[] } }>('/kept', { documents }).then(unwrap),
  }

  return {
    api,
    authAPI,
    keptAPI,
    userAPI,
    exportAPI,
    importAPI,
    workoutAPI,
    exerciseAPI,
    programAPI,
    weightAPI,
    statsAPI,
    foodAPI,
    savedFoodsAPI,
  }
}

export type LyftrClient = ReturnType<typeof createClient>
