// The changed weeks, per account. Who uses the app on the phone has them among the phone's own data,
// which is sent to the account and goes into the backup file. With a server of one's own they are kept
// here and, as the same documents, on that server (`client.keptAPI`); one without that page changes
// nothing, and what is here is sent once it has it.
import { useCallback, useEffect } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { addDays, i18n, todayStr, uuidV4, weekStartOf, type Exercise, type Free } from '@lyftr/shared'
import type { Change } from '@lyftr/shared/src/pro/types'
import { bareExercise, exercisesIn, namesIn, packChange, readChange, type WeekChangeDoc } from '@lyftr/shared/src/pro/weekDoc'
import { agreed, backDone, changeEnds, undone, type Preview, type StartedDay } from '@lyftr/shared/src/pro/week'
import { client, phoneData, useAuthStore, useServerStore } from '../../lib/lyftr'
import { useOnReceived } from '../../lib/received'
import { shopOwner } from '../../shop'

// What was trained under a change is read by it, for as long as that says anything.
const KEEP_DAYS = 400

export interface Kept {
  /** Every change of a program, oldest first. */
  programs: Record<number, Change[]>
  /** The Mondays of the weeks one was agreed for. */
  weeks: string[]
  /** Changed days that were started, for a server that does not know of covered days. */
  started: Record<number, StartedDay[]>
  /** The offer of an easier start that was left, by the day last trained before it. */
  left: Record<number, string>
  /** The language the exercises in `programs` are named in; not known for what an older app kept. */
  language?: string
}

const EMPTY: Kept = { programs: {}, weeks: [], started: {}, left: {}, language: undefined }

export const useFitStore = create<Kept & { owner: string | null }>(() => ({ ...EMPTY, owner: null }))

/** Every change has a lasting id, which its document is kept under. */
const lasting = (c: Change): Change => (c.uid ? c : { ...c, uid: uuidV4() })

const keyOf = (owner: string) => `lyftr_fit:${owner}`
const onPhone = () => (phoneData && useAuthStore.getState().place === 'phone' ? phoneData.weeks : null)

let loading: { owner: string; done: Promise<void> } | null = null

async function read(owner: string): Promise<void> {
  const raw = await AsyncStorage.getItem(keyOf(owner))
  const { started, left, programs, weeks, language } = { ...EMPTY, ...(raw ? JSON.parse(raw) as Partial<Kept> : null) }
  const held = await onPhone()?.changes()
  if (useFitStore.getState().owner !== owner) return
  useFitStore.setState(held ? { started, left, programs: held.programs, weeks: held.counted } : {
    started, left, weeks, language,
    programs: Object.fromEntries(Object.entries(programs).filter(([, list]) => Array.isArray(list)).map(([id, list]) => [id, list.map(lasting)])),
  })
  // Sent as it is held from now on: one from before changes had a lasting id would get another each time.
  if (!held && Object.values(programs).some((list) => Array.isArray(list) && list.some((c) => !c.uid))) save({})
}

/** Reads this account's changes; another's are never shown. */
export function loadFit(): Promise<void> {
  const owner = shopOwner()
  if (!owner) return Promise.resolve()
  if (loading?.owner !== owner || useFitStore.getState().owner !== owner) {
    useFitStore.setState({ ...EMPTY, owner })
    loading = { owner, done: read(owner).catch(() => {}).then(() => { void syncFit() }) }
  }
  return loading.done
}

/** Again, where another screen, a restore or another phone may have written. */
const reload = () => {
  const { owner } = useFitStore.getState()
  if (owner && owner === shopOwner() && onPhone()) void read(owner).catch(() => {})
  else void loadFit().then(() => { void rename(); return syncFit(VISIT_MS) })
}

let renaming = false
// A change keeps its exercises with their names, and a stand-in is in no program to read it from. After
// a switch of language they are asked for by the new one; with no answer it is tried again on the next visit.
async function rename(): Promise<void> {
  const { owner, programs, language } = useFitStore.getState()
  const to = i18n.resolvedLanguage
  if (!owner || !to || language === to || renaming || onPhone()) return
  const today = todayStr()
  const lives = (c: Change) => !c.ended && (c.stays || c.to >= today)
  const ids = [...new Set(Object.values(programs).flat().filter(lives).flatMap((c) => c.days).flatMap((d) => d.exercises).map((l) => l.exercise_id))]
  // Nothing to name: the next week agreed is kept with this language.
  if (!ids.length) return useFitStore.setState({ language: to })
  renaming = true
  try {
    const found = new Map(await Promise.all(ids.map(async (id) => [id, await client.exerciseAPI.get(id).then(bareExercise, (err) => {
      // One that is gone keeps the name it had.
      if (err?.response?.status === 404) return undefined
      throw err
    })] as const)))
    if (useFitStore.getState().owner !== owner || i18n.resolvedLanguage !== to) return
    const named = (c: Change): Change => ({
      ...c, days: c.days.map((d) => ({ ...d, exercises: d.exercises.map((l) => ({ ...l, exercise: found.get(l.exercise_id) ?? l.exercise })) })),
    })
    // From what is held now: a week may have been agreed while this was on its way.
    save({ language: to, programs: Object.fromEntries(Object.entries(useFitStore.getState().programs).map(([id, list]) => [id, list.map(named)])) })
  } catch {
    // Offline: the old names are still the right exercises.
  } finally {
    renaming = false
    if (i18n.resolvedLanguage !== to) void rename()
  }
}

function save(patch: Partial<Kept>): void {
  useFitStore.setState(patch)
  const { owner, programs, weeks, started, left, language } = useFitStore.getState()
  if (!owner) return
  const old = addDays(todayStr(), -KEEP_DAYS)
  const mine: Partial<Kept> = onPhone() ? { started, left } : {
    started, left, weeks, language,
    programs: Object.fromEntries(Object.entries(programs).map(([id, list]) => [id, list.filter((c, _, all) => c.to >= old || all.some((x) => x.stays && !x.ended && x.at === c.at))])),
  }
  void AsyncStorage.setItem(keyOf(owner), JSON.stringify(mine)).catch(() => {})
}

async function write(programId: number, changes: Change[]): Promise<void> {
  const phone = onPhone()
  if (phone) {
    const held = await phone.saveChanges(programId, changes)
    useFitStore.setState({ programs: held.programs, weeks: held.counted })
    return
  }
  const { programs, weeks } = useFitStore.getState()
  save({
    programs: { ...programs, [programId]: changes.map(lasting) },
    weeks: [...new Set([...weeks, ...changes.flatMap((c) => c.counted ?? [])])].sort(),
  })
  void syncFit()
}

/** How long after a visit another screen coming up makes no new one. */
const VISIT_MS = 30_000
/** The server's limit for one request. */
const LOT = 50
let visiting: Promise<void> | null = null
let again = false
let visited: { owner: string | null; at: number } = { owner: null, at: 0 }

/** Brings this phone and a server of one's own to the same changes. */
export function syncFit(notWithin = 0): Promise<void> {
  const { owner } = useFitStore.getState()
  if (!owner || onPhone() || (visited.owner === owner && Date.now() - visited.at < notWithin)) return visiting ?? Promise.resolve()
  if (visiting) {
    again = true
    return visiting
  }
  visiting = (async () => {
    do {
      again = false
      visited = { owner: useFitStore.getState().owner, at: Date.now() }
      // Nothing in reach, or a server without the page: everything waits here.
      await exchange().catch(() => {})
    } while (again)
  })().finally(() => { visiting = null })
  return visiting
}

type Listed = { uid: string; day: string | null; body: WeekChangeDoc; edited_at?: string }

async function exchange(): Promise<void> {
  const { owner } = useFitStore.getState()
  if (!owner) return
  const here = () => useFitStore.getState().owner === owner && shopOwner() === owner && !onPhone()
  const listed = await client.keptAPI.list('week_change') as Listed[]
  if (!here() || !Array.isArray(listed)) return
  const theirs = new Map(listed.map((d) => [d.uid, d]))
  const local = () => Object.entries(useFitStore.getState().programs).flatMap(([id, list]) => list.map((c) => ({ id: Number(id), c })))
  // A change is only ever new or ended, so there is nothing to choose between two versions of one.
  const toSend = () => local().filter(({ c }) => !theirs.has(c.uid!) || (c.ended && !theirs.get(c.uid!)!.body.ended))
  const mine = new Set(local().map(({ c }) => c.uid))
  const old = addDays(todayStr(), -KEEP_DAYS)
  const lasts = new Set(listed.filter((d) => d.body?.stays && !d.body.ended).map((d) => d.body.at))
  const unknown = listed.filter((d) => !mine.has(d.uid) && d.day && Array.isArray(d.body?.days) && (d.body.to >= old || lasts.has(d.body.at)))
  const programs = unknown.length || toSend().length ? (await client.programAPI.list({ limit: 100 })) ?? [] : []
  const byUid = new Map(programs.map((p) => [p.uid, p]))
  const readable = unknown.filter((d) => byUid.has(d.body.program_uid))
  // A stand-in for another place is in no program: its name is read from the list.
  const used = programs.flatMap((p) => p.days ?? []).flatMap((d) => d.exercises ?? []).map((l) => l.exercise)
  const [uids, ids] = [new Set(used.map((e) => e?.uid)), new Set(used.map((e) => e?.id))]
  const all: Exercise[] = readable.some((d) => exercisesIn(d.body).some((uid) => !uids.has(uid)))
    || toSend().some(({ c }) => c.days.some((d) => d.exercises.some((l) => !ids.has(l.exercise_id)))) ? await everyExercise() : []
  if (!here()) return

  const names = new Map(programs.map((p) => [p.id, namesIn(p, [...used, ...all])]))
  const now = useFitStore.getState()
  const next: Record<number, Change[]> = Object.fromEntries(Object.entries(now.programs).map(([id, list]) => [id, list.map((c) => {
    const ended = theirs.get(c.uid!)?.body.ended
    return ended && !c.ended ? { ...c, ended } : c
  })]))
  for (const d of readable) {
    const { id } = byUid.get(d.body.program_uid)!
    const { back, exerciseOf } = names.get(id)!
    const change = readChange(d, back, exerciseOf)
    if (change) next[id] = [...(next[id] ?? []), change].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
  }
  const counted = listed.flatMap((d) => (typeof d.body?.counted === 'string' ? d.body.counted : []))
  save({ programs: next, weeks: [...new Set([...now.weeks, ...counted])].sort() })

  const out = toSend().flatMap(({ id, c }) => {
    const program = programs.find((p) => p.id === id)
    const before = theirs.get(c.uid!)
    // Later than what it ends, whatever this phone's clock says.
    const edited_at = new Date(Math.max(Date.now(), before?.edited_at ? Date.parse(before.edited_at) + 1 : 0)).toISOString()
    try {
      // Its days stay as they were written: a row that is gone since must not lose its name.
      const body = before ? { ...before.body, ended: c.ended } : program?.uid ? packChange(c, program.uid, names.get(id)!.out) : null
      return body ? [{ uid: c.uid!, kind: 'week_change' as const, day: c.from, body, edited_at }] : []
    } catch {
      return []
    }
  })
  for (let i = 0; i < out.length; i += LOT) await client.keptAPI.put(out.slice(i, i + LOT))
}

export async function everyExercise(): Promise<Exercise[]> {
  const all: Exercise[] = []
  for (let page = 1; page <= 30; page++) {
    const next = (await client.exerciseAPI.list({ limit: 100, page })) ?? []
    all.push(...next)
    if (next.length < 100) break
  }
  return all
}

/** True when using a change now is one more than the free ones. A Sunday's is for the week to come. */
export const pastFree = (weeks: readonly string[], today: string, free: Free): boolean =>
  !weeks.includes(weekStartOf(changeEnds(today))) && free.left('changed_weeks', weeks.length) === 0

export async function agreeWeek(programId: number, preview: Pick<Preview, 'changes'>): Promise<void> {
  await loadFit()
  await write(programId, agreed(useFitStore.getState().programs[programId] ?? [], preview, todayStr(), new Date().toISOString()))
}

export async function undoWeek(programId: number): Promise<void> {
  const held = useFitStore.getState().programs[programId]
  if (held) await write(programId, undone(held, todayStr()))
}

/** Every lift is back at the plan's weight after a break: its easier weeks are over for good. */
export async function endWayBack(programId: number): Promise<void> {
  const held = useFitStore.getState().programs[programId]
  if (held) await write(programId, backDone(held, todayStr()))
}

/** A changed day was started: what it covers is done once its workout is logged. */
export function noteStarted(programId: number, day: StartedDay): void {
  const { started } = useFitStore.getState()
  save({ started: { ...started, [programId]: [...(started[programId] ?? []), day].slice(-20) } })
}

/** The easier start was not wanted after the break that began on `last`. */
export function leaveOffer(programId: number, last: string): void {
  save({ left: { ...useFitStore.getState().left, [programId]: last } })
}

// Signing out takes the changes with it.
useAuthStore.subscribe((now, before) => {
  if (!before.isAuthenticated || now.isAuthenticated || !before.user) return
  const owner = `${before.user.id}@${useServerStore.getState().serverUrl}`
  loading = null
  useFitStore.setState({ ...EMPTY, owner: null })
  void AsyncStorage.removeItem(keyOf(owner)).catch(() => {})
})

/** The store, read for whoever is signed in. */
export function useFitKept(): Kept {
  const userId = useAuthStore((s) => s.user?.id)
  const serverUrl = useServerStore((s) => s.serverUrl)
  useEffect(() => { reload() }, [userId, serverUrl])
  useOnReceived(useCallback(() => reload(), []))
  useEffect(() => {
    const opened = AppState.addEventListener('change', (state) => { if (state === 'active') reload() })
    i18n.on('languageChanged', reload)
    return () => { opened.remove(); i18n.off('languageChanged', reload) }
  }, [])
  const state = useFitStore()
  return state.owner === (userId ? `${userId}@${serverUrl}` : null) ? state : EMPTY
}
