// A goal's state as the documents that follow the account (phone documents of kind 'goal', or a
// server's kept_documents). What only grows is one document per thing, so that two phones add up
// instead of one standing over the other: nothing earned is ever lost. A choice is one document per
// field, where the later write stands. Pure: who stores them is the app's business.
import type { Exercise } from '../../types'
import type { GoalState } from './next'
import { isGoal, isMove, isStep, type Goal, type Move } from './plans'

export interface KeptDoc {
  uid: string
  kind: 'goal' | 'week_change'
  /** A calendar day, where the document has one. */
  day: string | null
  body: any
  /** When it was last written (ISO). Without it: now. */
  edited_at?: string
}

/** The time of a write nobody just made: it never stands over one somebody did. */
export const QUIET = '1970-01-01T00:00:00.000Z'

/** The fields that are a choice: the later write stands. */
export const CHOICES = ['current', 'why', 'days', 'aim', 'freeTold', 'worn', 'showGear', 'closer', 'stayed'] as const

/** What each choice is before anybody makes it. */
export const UNCHOSEN: Record<(typeof CHOICES)[number], unknown> = { current: null, why: null, days: null, aim: null, freeTold: false, worn: [], showGear: true, closer: null, stayed: null }

const isText = (v: unknown) => typeof v === 'string'
const orNone = (is: (v: unknown) => boolean) => (v: unknown) => v === null || is(v)
const isYesOrNo = (v: unknown) => typeof v === 'boolean'
const isDays = (v: unknown) => v === 2 || v === 3
const isList = (v: unknown, is: (x: unknown) => boolean) => Array.isArray(v) && v.every(is)
const READS: Record<(typeof CHOICES)[number], (v: unknown) => boolean> = {
  current: orNone(isGoal), why: orNone(isText), days: orNone(isDays), aim: orNone((v) => Number.isInteger(v) && (v as number) > 0),
  freeTold: isYesOrNo, worn: (v) => isList(v, isText), showGear: isYesOrNo, closer: orNone(isText), stayed: orNone(isText),
}
/** Whether this app can read that value of a choice: a later one may keep it in another shape. */
export const readsChoice = (field: string, value: unknown): boolean => READS[field as keyof typeof READS]?.(value) ?? false

export interface SyncedGoals {
  current: Goal | null
  why: string | null
  days: number | null
  aim: number | null
  freeTold: boolean
  worn: readonly string[]
  showGear: boolean
  closer: string | null
  stayed: string | null
  states: Partial<Record<Goal, GoalState>>
  /** Sessions planned, by the week's Monday. */
  planned: Record<string, 2 | 3>
  told: readonly string[]
  /** The exercise each move is logged as here. */
  exercises: Partial<Record<Move, Exercise>>
  /** Every exercise any phone of the account logs a move as, by its uid: all of them count. */
  uids: Record<string, { move: Move } & ExerciseName>
  /** What was earned: only ever added to, whatever the workouts read now say. */
  won: Won
}

export interface Won {
  gear: readonly string[]
  /** `pushups-3`: the goal and the step. */
  plates: readonly string[]
  reached: readonly Goal[]
}

/** An exercise as another phone can find it: by name, since numbers are each phone's own. */
export interface ExerciseName { name: string; custom: boolean }

const doc = (uid: string, body: Record<string, unknown>, day: string | null = null): KeptDoc => ({ uid: `goal-${uid}`, kind: 'goal', day, body })
const ms = (at: string) => Date.parse(at)
const isMoment = (at: unknown) => typeof at === 'string' && !Number.isNaN(ms(at))
const GOAL_PARTS = ['begin', 'field', 'session', 'move', 'try']

/** `pushups-3`: a plate of a goal and a step that this app has. */
export function isPlate(id: string): boolean {
  const at = id.lastIndexOf('-')
  const goal = id.slice(0, at)
  return isGoal(goal) && isStep(goal, Number(id.slice(at + 1)))
}

type KeptSession = NonNullable<GoalState['sessions']>[number]

/** Of a session, without the moves this app does not have: what they asked is no miss of the others. */
function readableSession({ confirmed, asked, ...s }: KeptSession): KeptSession {
  const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  return {
    ...s,
    ...(Array.isArray(confirmed) && { confirmed: confirmed.filter((c) => isMove(c?.move) && [c.reps, c.seconds].every((v) => v === undefined || isNumber(v))) }),
    ...(asked && typeof asked === 'object' && { asked: Object.fromEntries(Object.entries(asked).filter(([move, list]) => isMove(move) && isList(list, isNumber))) }),
  }
}

/** What of a goal's state this app has: null for a goal, or a beginning, that it does not. */
export function readable(state: GoalState): GoalState | null {
  const { goal, start, moves, sessions, tries, row, days, ...rest } = state
  if (!isGoal(goal) || !isStep(goal, start)) return null
  return {
    ...rest,
    goal,
    start,
    ...(isYesOrNo(row) && { row }),
    ...(isDays(days) && { days }),
    moves: (moves ?? []).filter((m) => isMoment(m?.at) && isStep(goal, m.to)),
    ...(sessions && { sessions: sessions.filter((s) => isMoment(s?.started_at) && (s.step === undefined || isStep(goal, s.step))).map(readableSession) }),
    ...(tries && { tries: tries.filter((x) => isMoment(x?.at) && isStep(goal, x.to)) }),
  }
}

export function docsOf(kept: SyncedGoals): KeptDoc[] {
  const out: KeptDoc[] = []
  for (const state of Object.values(kept.states)) {
    const { goal, began, start, moves, sessions = [], tries = [], ...rest } = state!
    out.push(doc(`${goal}-b-${began}-${start}`, { part: 'begin', goal, began, start }, began))
    for (const [field, value] of Object.entries(rest)) if (value !== undefined) out.push(doc(`${goal}-f-${field}`, { part: 'field', goal, field, value }))
    for (const value of sessions) out.push(doc(`${goal}-s-${ms(value.started_at)}`, { part: 'session', goal, value }))
    for (const value of moves) out.push(doc(`${goal}-m-${ms(value.at)}-${value.to}`, { part: 'move', goal, value }, value.day))
    for (const value of tries) out.push(doc(`${goal}-t-${ms(value.at)}-${value.to}`, { part: 'try', goal, value }, value.day))
  }
  for (const field of CHOICES) out.push(doc(`c-${field}`, { part: 'choice', field, value: kept[field] }))
  for (const [week, days] of Object.entries(kept.planned)) out.push(doc(`week-${week}-${days}`, { part: 'week', week, days }, week))
  for (const gear of kept.told) out.push(doc(`told-${gear}`, { part: 'told', gear }))
  const uids = { ...kept.uids }
  for (const [move, ex] of Object.entries(kept.exercises) as [Move, Exercise][]) {
    const named = { move, name: ex.catalog_name ?? ex.name, custom: !!ex.is_custom }
    if (ex.uid) uids[ex.uid] = named
    else out.push(doc(`ex-${move}`, { part: 'exercise', ...named }))
  }
  for (const [uid, { move, name, custom }] of Object.entries(uids)) {
    // A uid from a catalogue may hold what a document's name may not.
    out.push(doc(`ex-${move}-${uid}`.replace(/[^-_0-9a-zA-Z]/g, '_').slice(0, 59), { part: 'exercise', move, uid, name, custom }))
  }
  for (const what of ['gear', 'plates', 'reached'] as const) {
    for (const value of kept.won[what]) out.push(doc(`won-${what}-${value}`, { part: 'won', what, value }))
  }
  return out
}

/** A choice nobody made: nothing to send from a phone that never kept anything with the account. */
export const unchosen = ({ body }: KeptDoc): boolean => body.part === 'choice' && JSON.stringify(body.value) === JSON.stringify(UNCHOSEN[body.field as keyof typeof UNCHOSEN])

/** The documents `after` has that `before` did not have so. A choice nobody made on either side is none. */
export function changedDocs(before: SyncedGoals, after: SyncedGoals): KeptDoc[] {
  const held = new Map(docsOf(before).map((d) => [d.uid, JSON.stringify(d.body)]))
  return docsOf(after).filter((d) => held.get(d.uid) !== JSON.stringify(d.body))
}

/** What the documents say. Only what some document speaks of is named, so that laid over what a phone
 *  has it takes nothing away. What a newer app wrote and this one cannot read (a goal,
 *  a step, a move or a part it does not have) is skipped, and so stays as it is with the account. */
export function keptOf(docs: readonly { uid: string; body: any }[]): { kept: Partial<SyncedGoals>; names: Partial<Record<Move, ExerciseName>> } {
  const bodies = new Map(docs.map((d) => [d.uid, d.body]))
  const kept: Partial<SyncedGoals> = {}
  const names: Partial<Record<Move, ExerciseName>> = {}
  const begins: Partial<Record<Goal, { began: string; start: number }>> = {}
  const rest: Partial<Record<Goal, Record<string, unknown>>> = {}
  const lists: Record<string, any[]> = {}
  const list = (goal: string, part: string) => (lists[`${goal}/${part}`] ??= [])
  for (const b of bodies.values()) {
    if (!b || typeof b !== 'object') continue
    const goal = b.goal as Goal
    if (GOAL_PARTS.includes(b.part) && !isGoal(goal)) continue
    if (b.part === 'begin' && typeof b.began === 'string' && isStep(goal, b.start)) {
      const held = begins[goal]
      begins[goal] = held ? { began: held.began < b.began ? held.began : b.began, start: Math.max(held.start, b.start) } : { began: b.began, start: b.start }
    } else if (b.part === 'field' && typeof b.field === 'string') {
      (rest[goal] ??= {})[b.field] = b.value
    } else if ((b.part === 'session' || b.part === 'move' || b.part === 'try') && b.value) {
      list(goal, b.part).push(b.value)
    } else if (b.part === 'choice' && (CHOICES as readonly string[]).includes(b.field)) {
      if (!readsChoice(b.field, b.value)) continue
      (kept as Record<string, unknown>)[b.field] = b.value
    } else if (b.part === 'week' && typeof b.week === 'string' && (b.days === 2 || b.days === 3)) {
      // Planned lower once is planned lower: the kinder of the two counts.
      const planned = (kept.planned ??= {})
      planned[b.week] = Math.min(planned[b.week] ?? 3, b.days) as 2 | 3
    } else if (b.part === 'told' && typeof b.gear === 'string') {
      kept.told = [...(kept.told ?? []), b.gear].sort()
    } else if (b.part === 'exercise' && typeof b.name === 'string' && isMove(b.move)) {
      const named = { name: b.name, custom: !!b.custom }
      if (typeof b.uid === 'string') (kept.uids ??= {})[b.uid] = { move: b.move as Move, ...named }
      else names[b.move as Move] = named
    } else if (b.part === 'won' && typeof b.value === 'string' && ['gear', 'plates', 'reached'].includes(b.what)) {
      if ((b.what === 'plates' && !isPlate(b.value)) || (b.what === 'reached' && !isGoal(b.value))) continue
      const won = (kept.won ??= { gear: [], plates: [], reached: [] }) as unknown as Record<string, string[]>
      won[b.what] = [...won[b.what], b.value].sort()
    }
  }
  for (const { move } of Object.values(kept.uids ?? {})) delete names[move]
  // In one order, whatever order the documents came in.
  if (kept.uids) kept.uids = Object.fromEntries(Object.entries(kept.uids).sort(([a], [b]) => a.localeCompare(b)))
  const by = <T>(rows: T[], at: (row: T) => string) => rows.sort((x, y) => ms(at(x)) - ms(at(y)))
  for (const goal of Object.keys(begins) as Goal[]) {
    (kept.states ??= {})[goal] = readable({
      ...rest[goal],
      goal,
      ...begins[goal]!,
      sessions: by(list(goal, 'session'), (s) => s.started_at),
      moves: by(list(goal, 'move'), (m) => m.at),
      ...(list(goal, 'try').length && { tries: by(list(goal, 'try'), (x) => x.at) }),
    })!
  }
  return { kept, names }
}
