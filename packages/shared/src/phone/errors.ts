import './marker'
import { phoneError } from '../backend'
import type { Refusal } from './limits'

// The phone refuses in the server's words (backend/utils/codes.go): its codes, its statuses.
const STATUS = {
  ACCOUNT_NOT_FOUND: 401,
  ENTRY_DELETED: 410,
  ENTRY_NOT_FOUND: 404,
  EXERCISE_NOT_FOUND: 404,
  EXERCISE_NOT_CUSTOM: 403,
  INVALID_EXERCISE_ID: 400,
  INVALID_TAXONOMY: 422,
  INVALID_DATE: 400,
  INVALID_FROM_DATE: 400,
  INVALID_TO_DATE: 400,
  NOT_A_NUMBER: 400,
  PROGRAM_NOT_FOUND: 404,
  STARTER_UNAVAILABLE: 422,
  VALIDATION_FAILED: 422,
  WORKOUT_DELETED: 410,
  WORKOUT_NOT_FOUND: 404,
} as const

export const refusal = (code: keyof typeof STATUS, params?: Record<string, unknown>) => phoneError(STATUS[code], code, params)

/** Throws what a rule of limits.ts answered; nothing when it answered null. */
export function refuseAs(refused: Refusal | null): void {
  if (refused) throw phoneError(refused.status, refused.code, refused.params)
}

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
  readonly response = { status: 500, data: { error: 'INTERNAL_ERROR', code: 'INTERNAL_ERROR' }, phone: true }
  constructor(readonly reason: PhoneDataReason, readonly cause?: unknown) {
    super(`the phone's data cannot be opened: ${reason}`)
    this.name = 'PhoneDataError'
  }
}
