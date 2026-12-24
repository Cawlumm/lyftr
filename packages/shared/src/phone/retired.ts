// Client ids that must never make a row again: those of sets and weigh-ins that were removed or
// replaced. The server keeps one list per person (deleted_log_client_ids); here it is kept for good
// beside the documents. A deleted workout needs none: its document stays, under its client id.
import './marker'
import type { Reader, Writer } from './store'

const key = (id: string) => `gone:log:${id}`

export const retired = async (tx: Reader, id: string): Promise<boolean> => (await tx.meta(key(id))) !== null

export async function retire(tx: Writer, ids: readonly (string | undefined)[]): Promise<void> {
  for (const id of ids) if (id) await tx.setMeta(key(id), '1')
}

// The rows and days that went from a program which was later deleted. An add retried afterwards
// must not put them into another program.
const PROGRAM_ROWS = 'gone:program_rows'

export const goneProgramRows = async (tx: Reader): Promise<string[]> => JSON.parse((await tx.meta(PROGRAM_ROWS)) ?? '[]')

export async function retireProgramRows(tx: Writer, ids: readonly string[]): Promise<void> {
  if (ids.length) await tx.setMeta(PROGRAM_ROWS, JSON.stringify([...new Set([...(await goneProgramRows(tx)), ...ids])]))
}
