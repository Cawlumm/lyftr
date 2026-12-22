import { create } from 'zustand'
import { foodInstant, portionOf, type FoodLog, type FoodMeal, type FoodPortion } from '@lyftr/shared'
import { client, useLogOutbox } from './lyftr'
import { saveFoodLog } from './saveLog'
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
export const say = (notice: Omit<FoodNotice, 'id'>) => useFoodNotice.setState({ notice: { ...notice, id: ++nextId } })

/** Takes a queued entry off the phone. A request already on its way cannot be called back, so when
 *  it lands what it wrote is deleted. */
export async function withdraw(clientId: string): Promise<void> {
  const outbox = useLogOutbox.getState()
  await outbox.remove(clientId)
  // With the entry gone this sends nothing: it only hands back a request that is still out.
  void outbox.attempt(clientId).then(async (r) => {
    const id = r.outcome === 'sent' && clientId ? (r.result as FoodLog).id : null
    if (id == null) return
    await client.foodAPI.delete(id)
    useFoodNotice.getState().touch()
  }).catch(() => { say({ kind: 'stays', count: 1 }) })
}

interface Options {
  meal: FoodMeal
  day: string
  /** Kept under Mine: written by hand. */
  own?: boolean
  /** "Edit and retry": the refused entry this one comes from. */
  replaces?: string
}

async function save(food: FoodPortion, { meal, day, own, replaces }: Options) {
  const saved = await saveFoodLog({ food: { ...portionOf(food), ...(own ? { own: true } : {}) }, meal, day, replaces })
  if (saved.status === 'queued') {
    return { queued: true, undo: () => withdraw(saved.clientId) }
  }
  const id = (saved.sent as unknown as { result?: FoodLog }).result?.id
  return { queued: false, undo: async () => { if (id != null) await client.foodAPI.delete(id) } }
}

/** One request each, one Undo over all of them. Throws only when none of them was kept. */
export async function addFoods(foods: FoodPortion[], options: Options): Promise<void> {
  const results = await Promise.allSettled(foods.map((f) => save(f, options)))
  const kept = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (kept.length) {
    haptic.success()
    say({
      kind: 'added', count: kept.length, name: kept.length === 1 ? foods[0].name : undefined, meal: options.meal,
      queued: kept.some((k) => k.queued),
      undo: async () => { await Promise.all(kept.map((k) => k.undo())) },
    })
  }
  if (failed) throw failed.reason
}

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
