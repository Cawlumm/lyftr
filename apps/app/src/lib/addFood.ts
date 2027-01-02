import { create } from 'zustand'
import { foodInstant, portionOf, type FoodLog, type FoodMeal, type FoodPortion } from '@lyftr/shared'
import { client, useAuthStore, useLogOutbox, useServerStore } from './lyftr'
import { saveFoodLog } from './saveLog'
import { peekFood } from '../components/mascot/peek'
import { haptic } from './haptics'

// Every "add at once" goes through here, and says what it did where the day is shown, with Undo.

export interface FoodNotice {
  id: number
  kind: 'added' | 'saved' | 'removed' | 'stays'
  /** One food's name, or nothing when there were several. */
  name?: string
  count: number
  meal?: FoodMeal
  /** Kept on the phone: the server has not answered. */
  queued?: boolean
  /** How many of them the server would not take. */
  refused?: number
  /** When it was said: an old one is not shown. */
  at: number
  undo?: () => Promise<void>
}

export const useFoodNotice = create<{
  notice: FoodNotice | null
  clear: () => void
  /** Counts what was taken back: a day on screen reads again when it moves. */
  changed: number
  touch: () => void
}>((set) => ({
  notice: null,
  clear: () => set({ notice: null }),
  changed: 0,
  touch: () => set((s) => ({ changed: s.changed + 1 })),
}))

let nextId = 0
export const say = (notice: Omit<FoodNotice, 'id' | 'at'>) => useFoodNotice.setState({ notice: { ...notice, id: ++nextId, at: Date.now() } })

// What was said, and its Undo, belong to the account it was done in.
useAuthStore.subscribe((now, before) => {
  if (now.user?.id !== before.user?.id || now.isAuthenticated !== before.isAuthenticated) useFoodNotice.getState().clear()
})
useServerStore.subscribe((now, before) => {
  if (now.serverUrl !== before.serverUrl) useFoodNotice.getState().clear()
})

/** Takes a queued entry off the phone. A request already on its way cannot be called back, so when
 *  it lands what it wrote is deleted. */
export async function withdraw(clientId: string): Promise<void> {
  const outbox = useLogOutbox.getState()
  await outbox.remove(clientId)
  const take = async (id: number) => {
    await client.foodAPI.delete(id)
    useFoodNotice.getState().touch()
  }
  // It may have landed already; a throw here is the Undo saying it did not work.
  const landed = outbox.landed(clientId)
  if (landed != null) return take(landed)
  // With the entry gone this sends nothing: it only hands back a request that is still out.
  void outbox.attempt(clientId)
    .then((r) => (r.outcome === 'sent' ? take((r.result as FoodLog).id) : undefined))
    .catch(() => { say({ kind: 'stays', count: 1 }) })
}

interface Options {
  meal: FoodMeal
  day: string
  /** Kept under Mine: written by hand. */
  own?: boolean
  /** "Edit and retry": the refused entry this one comes from. */
  replaces?: string
}

/** One food written down, said by nobody: the caller says what it did. */
export async function keepFood(food: FoodPortion, { meal, day, own, replaces }: Options) {
  const saved = await saveFoodLog({ food: { ...portionOf(food), ...(own ? { own: true } : {}) }, meal, day, replaces })
  peekFood(day)
  if (saved.status === 'queued') {
    return { queued: true, undo: () => withdraw(saved.clientId) }
  }
  const id = (saved.sent as unknown as { result?: FoodLog }).result?.id
  return { queued: false, undo: async () => { if (id != null) await client.foodAPI.delete(id) } }
}

/** One request each, one Undo over all that were kept. Returns the ones the server refused, so only
 *  those are tried again; throws when none was kept. */
export async function addMany<T extends Options & { food: FoodPortion }>(items: T[]): Promise<T[]> {
  const results = await Promise.allSettled(items.map((i) => keepFood(i.food, i)))
  const kept = results.flatMap((r, i) => (r.status === 'fulfilled' ? [{ ...r.value, item: items[i] }] : []))
  const refused = items.filter((_, i) => results[i].status === 'rejected')
  if (!kept.length) {
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) throw failed.reason
    return refused
  }
  haptic.success()
  const one = kept.length === 1 ? kept[0].item : undefined
  say({
    kind: 'added', count: kept.length, name: one?.food.name, meal: one?.meal ?? (items.every((i) => i.meal === items[0].meal) ? items[0].meal : undefined),
    queued: kept.some((k) => k.queued), refused: refused.length || undefined,
    undo: async () => { await Promise.all(kept.map((k) => k.undo())) },
  })
  return refused
}

export const addFoods = async (foods: FoodPortion[], options: Options): Promise<FoodPortion[]> =>
  (await addMany(foods.map((food) => ({ ...options, food })))).map((i) => i.food)

/** Takes an entry away at once; Undo writes it again. */
export async function removeFood(entry: FoodLog): Promise<void> {
  await client.foodAPI.delete(entry.id)
  say({
    kind: 'removed', count: 1, name: entry.name,
    undo: async () => {
      await saveFoodLog({ food: portionOf(entry), meal: entry.meal, day: entry.logged_on, at: entry.logged_at })
    },
  })
}

/** The same entry on another day, its time of day with it. */
export const onDay = (entry: FoodLog, day: string, from: string) =>
  ({ logged_at: foodInstant(day, { logged_at: entry.logged_at, day: from }), logged_on: day })
