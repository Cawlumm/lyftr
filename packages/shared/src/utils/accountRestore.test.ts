import { createClient } from '../client'
import { i18n } from '../i18n'
import type { RestoreResult } from '../types'
import { refusalsByReason, restoreErrorMessage, restoreFileTooLarge, restoredKinds } from './accountRestore'

const said = (err: unknown) => restoreErrorMessage(err, i18n.t)
const answer = (status: number, code?: string, headers = {}) => ({ response: { status, headers, data: code ? { code } : '<html></html>' } })
const UNSURE = "The server didn't answer in time, so we don't know if it finished. Sending the same file again is safe: nothing is added twice."

describe('restoreErrorMessage', () => {
  it.each([
    ['a timeout', { code: 'ECONNABORTED', message: 'timeout of 180000ms exceeded' }],
    ['a dropped connection', new Error('Network Error')],
    ['a proxy that gave up waiting', answer(504)],
    ['a proxy that lost the server', answer(502)],
  ])('says after %s that it may have finished', (_, err) => {
    expect(said(err)).toBe(UNSURE)
  })

  it('does not claim that for a server that was never reached', () => {
    expect(said({ request: { _response: 'Failed to connect to /10.0.0.2:3000' } })).not.toBe(UNSURE)
  })

  it('has a sentence for each refusal', () => {
    expect(said(answer(400, 'RESTORE_NOT_EXPORT'))).toMatch(/isn't a Lyftr export/)
    expect(said(answer(400, 'BODY_NOT_JSON'))).toMatch(/isn't a Lyftr export/)
    expect(said(answer(413, 'RESTORE_TOO_LARGE'))).toMatch(/20 MB/)
    expect(said(restoreFileTooLarge())).toMatch(/20 MB/)
    expect(said(answer(413))).toMatch(/proxy/)
    expect(said(answer(503, 'RESTORE_CATALOG_NOT_READY'))).toMatch(/loading its exercise list/)
    expect(said(answer(403, 'DEMO_ACCOUNT_PROTECTED'))).toMatch(/demo account/)
    expect(said({ backupReason: 'unread' })).toMatch(/could not be read/)
  })

  it('tells another restore from too many requests by the wait the limiter names', () => {
    expect(said(answer(429, 'RATE_LIMITED'))).toMatch(/putting another file back/)
    expect(said(answer(429, 'RATE_LIMITED', { 'retry-after': '120' }))).not.toMatch(/another file/)
  })
})

const none = { added: 0, unchanged: 0, deleted: 0, refused: 0, zeroed: 0 }

it('shows only the kinds the file held', () => {
  const counts = { workouts: { ...none, added: 2 }, programs: none, food_logs: { ...none, refused: 1 } }
  expect(restoredKinds({ counts } as unknown as RestoreResult).map((k) => k.kind)).toEqual(['workouts', 'food_logs'])
})

it('groups refusals by reason, and stands an answer without a list', () => {
  const refusals = [{ kind: 'weight_logs', reason: 'day_taken' }, { kind: 'workouts', reason: 'invalid' }, { kind: 'weight_logs', reason: 'day_taken' }]
  expect(refusalsByReason({ refusals } as RestoreResult).map((g) => [g.reason, g.rows.length])).toEqual([['day_taken', 2], ['invalid', 1]])
  expect(refusalsByReason({} as RestoreResult)).toEqual([])
})

it('sends the file untouched as JSON, with an import\'s time, and counts as a change to the history', async () => {
  const store = new Map<string, string>()
  const onHistoryChanged = jest.fn()
  const client = createClient({
    get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => void store.set(k, v), remove: async (k: string) => void store.delete(k),
  } as Parameters<typeof createClient>[0], { onHistoryChanged })
  let sent: any
  client.api.defaults.adapter = async (config: any) => { sent = config; return { data: { data: { counts: {} } }, status: 200, statusText: '', headers: {}, config } }
  const text = '{ "schema_version": 1 }\n'
  await client.restoreAPI.run(text)
  expect(sent).toMatchObject({ url: '/restore', method: 'post', data: text, timeout: 180000 })
  expect(String(sent.headers['Content-Type'])).toMatch(/^application\/json/)
  expect(onHistoryChanged).toHaveBeenCalledTimes(1)
})
