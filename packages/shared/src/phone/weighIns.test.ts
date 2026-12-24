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
