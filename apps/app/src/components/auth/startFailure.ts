import type { UiMessage } from '@lyftr/shared'

const FULL = /disk is full|SQLITE_FULL|no space left/i

const says = (error: unknown, pattern: RegExp): boolean => {
  if (!(error instanceof Error)) return false
  return pattern.test(error.message) || says((error as Error & { cause?: unknown }).cause, pattern)
}

/** What "Get started" says when the phone's data did not start. */
export function startFailure(error: unknown): UiMessage {
  if (says(error, FULL)) return { key: 'auth.welcome.noRoom' }
  if (error instanceof Error && error.name === 'PhoneDataError') return { key: 'auth.welcome.couldNotOpen' }
  return { key: 'auth.welcome.startFailed' }
}
