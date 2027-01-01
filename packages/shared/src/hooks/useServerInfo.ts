import { useEffect, useState } from 'react'
import type { ServerInfo } from '../client'

type Probe = (
  base: string,
) => Promise<{ ok: true; info: ServerInfo } | { ok: false }>

// Cache keyed by server URL, module-level so it survives remounts. Both apps share it
// because both have exactly one server selected at a time.
const cache = new Map<string, ServerInfo>()
// Mounted hooks per server, so a refresh reaches the screens already showing it.
const listeners = new Map<string, Set<(info: ServerInfo) => void>>()

// Asks the server again and replaces the cached /info, updating every mounted hook for that
// URL. For a screen whose server just refused something its cached copy never mentioned (a
// setting changed since the first probe). A failed probe keeps what is cached and never throws.
export async function refreshServerInfoFor(base: string, probe: Probe): Promise<void> {
  try {
    const result = await probe(base)
    if (!result.ok) return
    cache.set(base, result.info)
    listeners.get(base)?.forEach((fn) => fn(result.info))
  } catch {
    // keep the cached copy
  }
}

// Fetches a backend's /info once per server URL and caches it, so the footer, Settings
// and the auth screens can show a live version and registration state. Returns null
// while loading or when the server is unreachable — callers render a graceful fallback
// rather than a stuck "Loading" (the failure mode some apps hit by hard-depending on
// the fetch).
//
// The probe is injected rather than imported: it keeps this hook free of the platform's
// API-client wiring, and lets each app's tests substitute one — same reason
// useServerList takes its fetcher.
//
// The cached copy can go stale within a session. Under REGISTRATION=first-user the
// server flips to closed the moment the owner registers, while this still says open, so
// the "Create account" link can linger until reload. That is acceptable precisely
// because the flag is advisory: registering navigates away anyway, and the server
// rejects a second signup regardless of what the UI offered.
export function useServerInfoFor(base: string, probe: Probe): ServerInfo | null {
  const [info, setInfo] = useState<ServerInfo | null>(() => cache.get(base) ?? null)

  useEffect(() => {
    const set = listeners.get(base) ?? new Set()
    set.add(setInfo)
    listeners.set(base, set)
    return () => {
      set.delete(setInfo)
    }
  }, [base])

  useEffect(() => {
    const cached = cache.get(base)
    if (cached) {
      setInfo(cached)
      return
    }
    let active = true
    probe(base).then((result) => {
      if (active && result.ok) {
        cache.set(base, result.info)
        setInfo(result.info)
      }
    })
    return () => {
      active = false
    }
    // probe is a module-level function in both apps; re-running on identity changes
    // would refetch on every render for no benefit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])

  return info
}

// Whether to offer a "Create account" affordance. Anything other than an explicit
// false means yes — a backend older than this feature omits the field entirely, and a
// new client must not hide a working signup link against an old server.
export function registrationOpen(info: ServerInfo | null | undefined): boolean {
  return info?.registration_open !== false
}

// Whether registration asks for an invite code. Only an explicit true, like demoMode(): a
// server that does not say is one that does not ask, and an old one ignores the field.
export function inviteRequired(info: ServerInfo | null | undefined): boolean {
  return info?.invite_required === true
}

const isHttpUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\/\S+$/i.test(v)

// The terms and privacy links to agree to at registration, only when the server gives both
// as http(s) URLs. One without the other, or anything else, means no consent step: the
// server's refusal is the real gate, this only decides what to draw.
export function termsLinks(info: ServerInfo | null | undefined): { terms: string; privacy: string } | null {
  return isHttpUrl(info?.terms_url) && isHttpUrl(info?.privacy_url)
    ? { terms: info.terms_url, privacy: info.privacy_url }
    : null
}

// Whether to offer one-tap demo sign-in. Only an explicit true counts — the inverse of
// registrationOpen() above, and deliberately so. A wrongly-shown "Create account" link
// costs a 403 on submit; a wrongly-shown demo button asks someone to sign in as an account
// that was never seeded, which fails and looks like the app is broken. So an old backend,
// an unreachable one, or a still-loading probe all mean no button.
export function demoMode(info: ServerInfo | null | undefined): boolean {
  return info?.demo_mode === true
}

// Whether a replayed POST /workouts with the same client_id returns the first workout instead
// of storing a second. Only an explicit true: an older server duplicates, so a queued workout
// gets one automatic send there rather than a retry loop.
export function idempotentWorkouts(info: ServerInfo | null | undefined): boolean {
  return info?.workout_client_id === true
}

// Whether a replayed POST /food with the same client_id returns the first entry instead of
// storing a second. Only an explicit true, like idempotentWorkouts(). Weight needs no flag: POST
// /weight is already one per day.
export function idempotentLogs(info: ServerInfo | null | undefined): boolean {
  return info?.log_client_id === true
}

// Whether this server can create custom exercises. Only an explicit true: an older server
// has no create endpoint, and offering a Create row that 404s reads as the app being broken.
export function customExercisePhotos(info: ServerInfo | null | undefined): boolean {
  return info?.custom_exercise_photos === true
}

export function customExercises(info: ServerInfo | null | undefined): boolean {
  return info?.custom_exercises === true
}

// Whether two exercises can be merged. Anything but an explicit false means yes: every server with
// own exercises can, and none says so. The phone's own data cannot.
export function customExerciseMerge(info: ServerInfo | null | undefined): boolean {
  return info?.custom_exercise_merge !== false
}

// Whether this server has the summary/progress/workouts endpoints. Only an explicit true: an
// older server answers 404, and the app falls back to the old PR and history cards.
export function exerciseHistory(info: ServerInfo | null | undefined): boolean {
  return info?.exercise_history === true
}

// Whether the server serves the year-in-review rollup. Only an explicit true, like customExercises().
export function yearReview(info: ServerInfo | null | undefined): boolean {
  return info?.year_review === true
}

// Whether the server can import a workout CSV. Only an explicit true, like yearReview(): an older
// server has no endpoint, and a row that 404s reads as the app being broken.
export function dataImport(info: ServerInfo | null | undefined): boolean {
  return info?.data_import === true
}

// Whether the server reads a JSON export back in. Only an explicit true, like dataImport().
export function accountRestore(info: ServerInfo | null | undefined): boolean {
  return info?.account_restore === true
}
