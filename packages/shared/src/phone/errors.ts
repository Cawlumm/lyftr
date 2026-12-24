import './marker'
import { phoneError } from '../backend'

// The phone refuses in the server's words (backend/utils/codes.go): its codes, its statuses.
const STATUS = {
  ACCOUNT_NOT_FOUND: 401,
  INTERNAL_ERROR: 500,
  EXERCISE_NOT_FOUND: 404,
  EXERCISE_NOT_CUSTOM: 403,
  EXERCISE_NAME_TAKEN: 409,
  CUSTOM_EXERCISE_LIMIT: 409,
  INVALID_EXERCISE_ID: 400,
  INVALID_TAXONOMY: 422,
  NOT_A_NUMBER: 400,
  INVALID_CLIENT_ID: 422,
  VALIDATION_FAILED: 422,
  INSTRUCTIONS_TOO_MANY: 422,
  INSTRUCTION_TOO_LONG: 422,
  INSTRUCTION_CONTROL_CHARS: 422,
  INSTRUCTIONS_TEXT_TOO_LONG: 422,
  DISPLAY_NAME_CONTROL_CHARS: 400,
  TIMEZONE_EMPTY: 400,
  UNKNOWN_TIMEZONE: 400,
} as const

export const refusal = (code: keyof typeof STATUS, params?: Record<string, unknown>) => phoneError(STATUS[code], code, params)

/** One broken field rule, as the server's validator reports it. */
export type Violation = { code: string; params: Record<string, unknown> }

/** Every broken rule at once, as the server answers them. Nothing when none is broken. */
export function checkFields(violations: Violation[]): void {
  if (violations.length) throw refusal('VALIDATION_FAILED', { violations })
}

/** Characters as the server counts them: code points, not UTF-16 units. */
export const length = (s: string) => Array.from(s).length

/** Control characters (Go's unicode.IsControl). */
export const hasControl = (s: string) => /[\u0000-\u001f\u007f-\u009f]/.test(s)

/** The database's own errors (a full disk, a damaged page) carry no answer, and the app would read one
 *  without as a server out of reach. */
export function asPhoneFailure(err: unknown): Error {
  const error = (err instanceof Error || (typeof err === 'object' && err) ? err : new Error(String(err))) as Error & { response?: unknown }
  if (!error.response) error.response = phoneError(500, 'INTERNAL_ERROR').response
  return error
}

export type PhoneDataReason = 'newer' | 'upgrade' | 'unreadable'

/** The database is there and this version cannot use it. The file is as it was. */
export class PhoneDataError extends Error {
  readonly response = { status: 500, data: { error: 'INTERNAL_ERROR', code: 'INTERNAL_ERROR' } }
  constructor(readonly reason: PhoneDataReason, readonly cause?: unknown) {
    super(`the phone's data cannot be opened: ${reason}`)
    this.name = 'PhoneDataError'
  }
}
