import type { TFunction } from 'i18next'
import { apiErrorCode, apiErrorMessage } from '../client'
import type { RestoreCount, RestoreRefusal, RestoreResult } from '../types'
import { classifyNetworkError } from './networkError'

// The server's own bound (backend MaxRestoreBytes).
export const RESTORE_MAX_BYTES = 20 * 1024 * 1024

// Shaped like the server's refusal, so a file known to be too large gets the same sentence unsent.
export const restoreFileTooLarge = () =>
  Object.assign(new Error('restore file over the size limit'), {
    response: { status: 413, data: { code: 'RESTORE_TOO_LARGE' } },
  })

// A proxy's own 502, 503 or 504: the server behind it may have gone on with the file.
const PROXY_GAVE_UP = [502, 503, 504]

// A failed restore in words. Without an answer nobody knows whether it finished, and it is said so:
// sending the same file again adds nothing twice.
export function restoreErrorMessage(err: any, t: TFunction): string {
  if (err?.backupReason === 'unread') return t('settings.data.restore.unread')
  const response = err?.response
  const code = apiErrorCode(err)
  if (!response) {
    const why = classifyNetworkError(err)
    if (why === 'timeout' || why === 'unknown') return t('settings.data.restore.unsure')
  } else if (code === null) {
    if (PROXY_GAVE_UP.includes(response.status)) return t('settings.data.restore.unsure')
    if (response.status === 413) return t('settings.data.restore.tooBigHere')
  } else if (code === 'DEMO_ACCOUNT_PROTECTED') {
    return t('settings.data.restore.demo')
  } else if (code === 'RATE_LIMITED' && !response.headers?.['retry-after']) {
    // The limiter names a wait; without one it is the server's single place for a restore.
    return t('settings.data.restore.busy')
  } else if (response.status === 400) {
    return t('settings.data.restore.notExport')
  }
  return apiErrorMessage(err, t('settings.data.restore.failed'))
}

export const RESTORE_KINDS = [
  'workouts', 'programs', 'weight_logs', 'food_logs', 'own_foods', 'saved_foods', 'custom_exercises', 'tracking_overrides',
] as const
export type RestoreKind = (typeof RESTORE_KINDS)[number]

const inFile = (c: RestoreCount) => c.added + c.unchanged + c.deleted + c.refused

/** The kinds the file held anything of, in the order they are shown. */
export const restoredKinds = (result: RestoreResult): { kind: RestoreKind; count: RestoreCount }[] =>
  RESTORE_KINDS.flatMap((kind) => {
    const count = result.counts?.[kind]
    return count && inFile(count) > 0 ? [{ kind, count }] : []
  })

/** The refused rows by reason, in the order the server named them. */
export function refusalsByReason(result: RestoreResult): { reason: string; rows: RestoreRefusal[] }[] {
  const groups = new Map<string, RestoreRefusal[]>()
  for (const row of result.refusals ?? []) groups.set(row.reason, [...(groups.get(row.reason) ?? []), row])
  return [...groups].map(([reason, rows]) => ({ reason, rows }))
}
