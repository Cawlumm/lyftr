import { create } from 'zustand'
import { foodInstant, portionOf, type FoodLog, type FoodMeal, type FoodPortion } from '@lyftr/shared'
import { client, useLogOutbox } from './lyftr'
import { saveFoodLog } from './saveLog'
import { haptic } from './haptics'

// Every "add at once" goes through here, and says what it did where the day is shown, with Undo.

export interface FoodNotice {
  id: number
  kind: 'added' | 'saved' | 'removed'
  /** One food's name, or nothing when there were several. */
  name?: string
  count: number
  meal?: FoodMeal
  /** Kept on the phone: the server has not answered. */
  queued?: boolean
  undo?: () => Promise<void>
}

export const useFoodNotice = create<{ notice: FoodNotice | null; clear: () => void }>((set) => ({
  notice: null,
  clear: () => set({ notice: null }),
}))

let nextId = 0
export const say = (notice: Omit<FoodNotice, 'id'>) => useFoodNotice.setState({ notice: { ...notice, id: ++nextId } })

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
    return { queued: true, undo: () => useLogOutbox.getState().remove(saved.clientId) }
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
