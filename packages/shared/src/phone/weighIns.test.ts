import file from './cases/weighIns.json'
import { runCases, type CaseFile } from './cases/runner'
import { deleteWeight, logWeight, updateWeight, weighIns, weightStats, type WeighInFilter, type WeighInRequest } from './weighIns'
import type { WeightLog } from '../types'

interface Action { op: string; id?: number; req?: WeighInRequest; today?: string; filter?: WeighInFilter }

// The row as the cases hold it: not when it was made.
const row = ({ created_at: _made, ...log }: WeightLog) => log
const NOW = '2026-04-30T12:00:00Z'

// Keeps the rows as a store would, so that each step is judged on what the ones before wrote.
runCases(file as unknown as CaseFile<{ actions: Action[] }, unknown>, ({ actions }) => {
  let rows: WeightLog[] = []
  let made = 0
  const deleted = new Set<string>()
  return actions.map((a) => {
    if (a.op === 'list') return weighIns(rows, a.filter).map(row)
    if (a.op === 'stats') return weightStats(rows, a.today!)
    const req = a.req!
    const done = a.op === 'log' ? logWeight(rows, deleted, req, req.logged_on!, made + 1, NOW)
      : a.op === 'update' ? updateWeight(rows, a.id!, req, req.logged_on!, NOW)
        : deleteWeight(rows, a.id!)
    if ('code' in done) return { status: done.status, code: done.code, rows: weighIns(rows).map(row) }
    done.retired.forEach((id) => deleted.add(id))
    rows = rows.filter((l) => !done.removed.includes(l.id))
    const log = 'log' in done ? done.log : undefined
    if (log) {
      if (log.id > made) made = log.id
      rows = [...rows.filter((l) => l.id !== log.id), log]
    }
    return { status: done.status, ...(log && { log: row(log) }), rows: weighIns(rows).map(row) }
  })
})

it('lists 90 unless asked and takes no more than 1000 at once', () => {
  const rows = Array.from({ length: 1001 }, (_, i): WeightLog =>
    ({ id: i + 1, weight: 100, logged_at: '2026-01-01T00:00:00Z', logged_on: '2026-01-01' }))
  expect(weighIns(rows)).toHaveLength(90)
  expect(weighIns(rows, { limit: 1001 })).toHaveLength(90)
  expect(weighIns(rows, { limit: 1000 })).toHaveLength(1000)
})

// What the cases leave out: when a row was made, the clock, and a row from before rows had a day.
it('keeps when a row was made, stamps a save with no time, and files an old row by its instant', () => {
  const made: WeightLog = { id: 1, weight: 100, logged_at: '2026-01-01T08:00:00Z', logged_on: '2026-01-01', created_at: '2026-01-01T08:00:00Z' }
  const over = logWeight([made], new Set(), { weight: 101 }, '2026-01-01', 2, NOW)
  expect(over).toMatchObject({ log: { id: 1, created_at: '2026-01-01T08:00:00Z', logged_at: NOW } })
  expect(updateWeight([made], 1, { weight: 101 }, '2026-01-01', NOW))
    .toMatchObject({ log: { created_at: '2026-01-01T08:00:00Z', logged_at: NOW } })
  expect(logWeight([], new Set(), { weight: 101 }, '2026-01-01', 2, NOW)).toMatchObject({ log: { id: 2, created_at: NOW } })
  const old = { id: 3, weight: 90, logged_at: '2025-12-31T23:00:00Z' } as WeightLog
  expect(weighIns([made, old], { to: '2025-12-31' })).toEqual([old])
  expect(logWeight([old], new Set(), { weight: 91 }, '2025-12-31', 4, NOW)).toMatchObject({ log: { id: 3 } })
})
