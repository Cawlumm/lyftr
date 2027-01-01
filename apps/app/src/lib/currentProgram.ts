import { create } from 'zustand'
import { nextStartableDay, type LyftrClient, type Program } from '@lyftr/shared'
import { storage } from './storage'

// Which program is the current one: the first a list gives with something to do. A list is newest first,
// so without this every copy took over. What was chosen on this phone goes before that, the last choice
// first: when it is deleted or has nothing in it yet, the one before it is current again.
export const CURRENT_PROGRAM_KEY = 'lyftr_current_program'
const KEPT = 5

/** `uid` names the program on every phone of the account, so it still holds after signing in; an older
 *  server sends none, and there the number counts for its owner only. */
interface Choice { owner: string; id: number; uid?: string }

const isChoice = (v: unknown): v is Choice => {
  const c = v as Choice | null
  return typeof c?.owner === 'string' && typeof c.id === 'number'
}

interface Store { chosen: Choice[]; listed: { owner: string; programs: Program[] } | null }
export const useProgramChoice = create<Store>(() => ({ chosen: [], listed: null }))

let owner = () => ''
let reading: Promise<void> | null = null
const readOnce = () => (reading ??= (async () => {
  try {
    const kept: unknown = JSON.parse((await storage.get(CURRENT_PROGRAM_KEY)) ?? 'null')
    if (Array.isArray(kept)) useProgramChoice.setState((s) => (s.chosen.length ? s : { chosen: kept.filter(isChoice) }))
  } catch {
    // An unreadable choice is no choice.
  }
})())

/** Forgets every choice, here and in storage. */
export async function forgetCurrentProgram(): Promise<void> {
  useProgramChoice.setState({ chosen: [], listed: null })
  await storage.remove(CURRENT_PROGRAM_KEY)
}

const isIt = (c: Choice, p: Program, who: string) => (c.uid && p.uid ? c.uid === p.uid : c.owner === who && c.id === p.id)

export function currentFirst(programs: Program[], chosen: readonly Choice[], who: string): Program[] {
  const place = (p: Program) => {
    const at = chosen.findIndex((c) => isIt(c, p, who))
    return at < 0 ? chosen.length : at
  }
  return chosen.length ? [...programs].sort((a, b) => place(a) - place(b)) : programs
}

/** Every full list the client gives has the current program first, for all the screens that ask what is next. */
export function listCurrentFirst(client: LyftrClient, ownerNow: () => string): LyftrClient {
  owner = ownerNow
  const list = client.programAPI.list
  client.programAPI.list = async (params) => {
    const who = owner()
    const [rows] = await Promise.all([list(params), readOnce()])
    if (!Array.isArray(rows) || params?.q || params?.offset) return rows
    const programs = currentFirst(rows, useProgramChoice.getState().chosen, who)
    if (owner() === who) useProgramChoice.setState({ listed: { owner: who, programs } })
    return programs
  }
  return client
}

/** The current program as last read; null when none was, or none has anything to do. */
export const currentProgram = (s: Store = useProgramChoice.getState()): Program | null =>
  (s.listed?.owner === owner() && nextStartableDay(currentFirst(s.listed.programs, s.chosen, owner()))?.program) || null

/** Makes this the current program, on this phone. */
export async function makeCurrent({ id, uid }: Pick<Program, 'id' | 'uid'>): Promise<void> {
  await readOnce()
  const who = owner()
  const known = uid ?? useProgramChoice.getState().listed?.programs.find((p) => p.id === id)?.uid
  const next: Choice = { owner: who, id, ...(known && { uid: known }) }
  const chosen = [next, ...useProgramChoice.getState().chosen.filter((c) => !(c.owner === who && c.id === id) && !(known && c.uid === known))].slice(0, KEPT)
  useProgramChoice.setState({ chosen })
  await storage.set(CURRENT_PROGRAM_KEY, JSON.stringify(chosen)).catch(() => {})
}

/** Before a copy is made: what is current now stays so. */
export async function keepCurrent(client: Pick<LyftrClient, 'programAPI'>): Promise<void> {
  await client.programAPI.list({ limit: 100 }).catch(() => {})
  const now = currentProgram()
  if (now) await makeCurrent(now)
}

/** A new program that is not a copy takes over, as the newest always has; only a choice made before stands in its way. */
export async function newIsCurrent(made: Pick<Program, 'id' | 'uid'>): Promise<void> {
  await readOnce()
  if (useProgramChoice.getState().chosen.length) await makeCurrent(made)
}
