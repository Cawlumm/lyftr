import { create } from 'zustand'
import type * as types from '../types'
import type { StorageAdapter } from '../storage'
import type { LyftrClient } from '../client'
import { portionOf } from '../utils/food'
import { isRecord } from './workoutSession'

// What is usually eaten, yesterday's entries, own foods and favourites, kept on the phone so that
// adding works with no signal. Like lastSets: one account's copy at a time, and nothing here raises.
export const USUAL_FOOD_KEY = 'lyftr_usual_food'

export interface UsualFood {
  /** The day the reader asked for: `yesterday` is the day before this one and no other. */
  date: string
  usual: types.FoodPortion[]
  yesterday: types.FoodPortion[]
  own: types.UsualFoodAnswer['own']
  favorites: types.SavedFood[]
}

export interface UsualFoodStore extends UsualFood {
  sync: (date: string, hour: number) => Promise<void>
  /** A favourite or an own food changed on this screen: keep that too. */
  change: (patch: Partial<Pick<UsualFood, 'own' | 'favorites'>>) => void
  follow: () => void
  forget: () => void
}

const EMPTY: UsualFood = { date: '', usual: [], yesterday: [], own: [], favorites: [] }

const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v.filter(isRecord) as T[]) : [])

const foods = (v: unknown): types.FoodPortion[] => list<types.FoodPortion>(v).map(portionOf)
const ownFoods = (v: unknown): UsualFood['own'] => list<UsualFood['own'][number]>(v).map((f) => ({ ...portionOf(f), id: f.id }))

const dayBefore = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
}

export function createUsualFoodStore(
  client: LyftrClient, storage: StorageAdapter, ownerOf: () => types.SessionOwner | null,
) {
  let account = 0
  let writing: Promise<unknown> = Promise.resolve()
  const write = (op: () => Promise<void>) => { writing = writing.then(op).catch(() => {}) }

  return create<UsualFoodStore>((set, get) => {
    const keep = () => {
      const owner = ownerOf()
      if (!owner) return
      const { date, usual, yesterday, own, favorites } = get()
      const value = JSON.stringify({ owner, date, usual, yesterday, own, favorites })
      write(() => storage.set(USUAL_FOOD_KEY, value))
    }

    const restore = async (owner: types.SessionOwner) => {
      const mine = account
      try {
        await writing
        const kept: unknown = JSON.parse((await storage.get(USUAL_FOOD_KEY)) ?? 'null')
        if (mine !== account || get().date || !isRecord(kept) || !isRecord(kept.owner)) return
        if (kept.owner.user_id !== owner.user_id || kept.owner.server_url !== owner.server_url) return
        set({
          date: String(kept.date ?? ''), usual: foods(kept.usual), yesterday: foods(kept.yesterday),
          own: ownFoods(kept.own), favorites: list(kept.favorites),
        })
      } catch {
        // An unreadable copy is no copy.
      }
    }

    // A server from before /food/usual: the two days it can list stand in.
    const read = async (date: string, hour: number): Promise<Omit<UsualFood, 'favorites' | 'date'> & { user_id?: number }> => {
      try {
        const a = await client.foodAPI.usual(date, hour)
        return { user_id: a.user_id, usual: foods(a.usual), yesterday: foods(a.yesterday), own: ownFoods(a.own) }
      } catch (err) {
        if ((err as { response?: { status?: number } })?.response?.status !== 404) throw err
        const [today, before] = await Promise.all([client.foodAPI.list(date), client.foodAPI.list(dayBefore(date))])
        const seen = new Set<string>()
        const usual = list<types.FoodLog>(today).filter((e) => !seen.has(e.name) && !!seen.add(e.name)).map(portionOf)
        return { usual, yesterday: list<types.FoodLog>(before).map(portionOf), own: [] }
      }
    }

    const drop = () => { account++; set(EMPTY) }

    return {
      ...EMPTY,

      sync: async (date, hour) => {
        const owner = ownerOf()
        if (!owner) return
        const mine = account
        await restore(owner)
        const [answer, favorites] = await Promise.all([
          read(date, hour).catch(() => null),
          client.savedFoodsAPI.list().catch(() => null),
        ])
        // A tab left open while another signed in: an answer that is not this owner's is nobody's.
        if (mine !== account || (answer?.user_id != null && answer.user_id !== ownerOf()?.user_id)) return
        if (answer) set({ date, usual: answer.usual, yesterday: answer.yesterday, own: answer.own })
        if (Array.isArray(favorites)) set({ favorites })
        if (answer || favorites) keep()
      },

      change: (patch) => { set(patch); keep() },

      follow: drop,

      forget: () => {
        drop()
        write(() => storage.remove(USUAL_FOOD_KEY))
      },
    }
  })
}
