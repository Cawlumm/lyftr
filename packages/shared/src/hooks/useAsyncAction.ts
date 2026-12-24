import { useCallback, useEffect, useRef, useState } from 'react'
import { apiErrorMessage } from '../client'
import { useTranslation } from '../i18n'

export interface AsyncAction<A extends unknown[]> {
  /** True while the action is in flight. Gate the button on this. */
  busy: boolean
  /** '' until the action fails, then the sentence a person should read. */
  error: string
  /** Counts failures, 0 until the first. Unlike `error`, it does not change with the language, so key an effect that raises a toast or scrolls on this. */
  failureKey: number
  /** Runs the action. Resolves true on success, false if it failed. */
  run: (...args: A) => Promise<boolean>
  /** Drop a stale message — on dismiss, or when the form changes underneath it. */
  reset: () => void
}

// One way to run a request that can fail.
//
// Before this there were forty-odd copies of the same six lines — set a busy flag, try,
// await, catch, set a message, clear the flag — and they did not agree. Some read
// `err.response.data.error` directly, which is empty for the failures that matter most
// (a timeout has no response at all), so the screen fell back to "Failed to save" and
// told the user nothing. Some caught with a bare `catch {}` and said nothing whatsoever,
// which made a failed delete look identical to a tap that never registered. Several
// dismissed the sheet they were in, sending the explanation to a banner at the top of a
// list the user had scrolled away from.
//
// Those were not sloppy call sites; they were forty chances to get one thing right.
// `apiErrorMessage` lives INSIDE this hook for that reason: the wording is no longer
// something a call site can bypass, forget, or half-remember.
//
// What it deliberately does not do: decide what success means. Navigating, closing a
// sheet, refetching a list — that stays in the action, where the screen can see it.
export function useAsyncAction<A extends unknown[] = []>(
  action: (...args: A) => Promise<unknown>,
  fallbackMessage: string,
): AsyncAction<A> {
  // Subscribes this hook to a language switch, so `error` below is re-derived in the new
  // language rather than frozen in the one the failure happened in.
  useTranslation()
  const [busy, setBusy] = useState(false)
  // The failure itself, not its text: the sentence is made at render from the fallback the
  // caller passes this render, so a visible banner follows a live language switch.
  const [failure, setFailure] = useState<{ cause: unknown } | null>(null)
  const [failureKey, setFailureKey] = useState(0)

  // Latest-callback refs. Screens pass an inline closure that reads current state, so
  // `action` has a fresh identity every render — capturing it in the useCallback deps
  // would give `run` a fresh identity too, and `run` is handed to memoized rows and
  // cards. Reading through a ref keeps `run` permanently stable while still calling the
  // newest closure, so a per-second tick elsewhere on the screen cannot invalidate it.
  const latest = useRef(action)
  latest.current = action
  const fallback = useRef(fallbackMessage)
  fallback.current = fallbackMessage

  // A successful action usually navigates away or closes the surface it lives on, so by
  // the time the promise resolves this component may be gone. Setting state then is a
  // no-op in React 18+, but the guard keeps that an intention rather than a coincidence.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // One run at a time: `busy` reaches the button a render late, and a second tap before that
  // would send a second create.
  const running = useRef(false)

  const run = useCallback(async (...args: A): Promise<boolean> => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setFailure(null)
    try {
      await latest.current(...args)
      return true
    } catch (err) {
      if (mounted.current) {
        setFailure({ cause: err })
        setFailureKey((k) => k + 1)
      }
      return false
    } finally {
      running.current = false
      // In `finally`, not only on the failure path: a screen that stays put after
      // succeeding (Settings, a password change) would otherwise read "Saving…" forever.
      if (mounted.current) setBusy(false)
    }
  }, [])

  const reset = useCallback(() => setFailure(null), [])

  const error = failure ? apiErrorMessage(failure.cause, fallback.current) : ''
  return { busy, error, failureKey, run, reset }
}
