// Food on the phone (controllers/food.go). foodDiary.ts and foodLists.ts say what a call writes;
// foodFetch.ts asks the outside database, and keeps what it read in the `kept` table.
import './marker'
import type { Backend } from '../backend'
import type { FoodLog } from '../types'
import { addDays, instantToDay } from '../utils/dateUtils'
import { FOOD_HISTORY_DAYS, stampFood } from '../utils/stamp'
import type { PhoneContext } from './context'
import { freeUid, sentBody } from './documents'
import { refusal, refuseAs } from './errors'
import {
  dateRefusal, deleteFood, foodByDay, foodHistory, foodStats, getFood, logFood, updateFood,
  type FoodRequest, type FoodRow, type OwnFoodRow, type SavedFoodLog,
} from './foodDiary'
import { createFoodFetch, type FetchLike } from './foodFetch'
import { deleteOwnFood, deleteSavedFood, savedFoods, saveFood, usualFood, USUAL_DAYS, type SavedFoodRow } from './foodLists'
import type { Refusal } from './limits'
import { retire, retired } from './retired'
import { PHONE_USER_ID } from './settings'
import type { Doc, Kind, Reader, Writer } from './store'

type Body = Omit<FoodRow, 'id' | 'user_id'>
type OwnBody = Omit<OwnFoodRow, 'id'>
type SavedBody = Omit<SavedFoodRow, 'id'>

const asRow = (doc: Doc<Body>): FoodRow => ({ ...doc.body, id: doc.n, user_id: PHONE_USER_ID })
const asOwn = (doc: Doc<OwnBody>): OwnFoodRow => ({ ...doc.body, id: doc.n })
const asSaved = (doc: Doc<SavedBody>): SavedFoodRow => ({ ...doc.body, id: doc.n })

// An answer names no offset.
const answer = ({ tz_offset_minutes: _, ...row }: FoodRow): FoodLog => row

const accepted = <T extends object>(done: T | Refusal): T => {
  if ('code' in done) refuseAs(done as Refusal)
  return done as T
}

const all = async <B, R>(tx: Reader, kind: Kind, as: (doc: Doc<B>) => R) => (await tx.list<B>(kind)).map(as)

const rowsBetween = async (tx: Reader, from: string, to?: string) => (await tx.list<Body>('food', { from, to })).map(asRow)

const one = async (tx: Reader, id: number) => {
  const doc = await tx.byNumber<Body>('food', id)
  return { doc, rows: doc ? [asRow(doc)] : [] }
}

const ownFoods = (tx: Reader) => all<OwnBody, OwnFoodRow>(tx, 'own_food', asOwn)

// The entry and the own food it brings along, in the write of the caller.
async function write(tx: Writer, saved: SavedFoodLog, uid: string, byHand: boolean): Promise<FoodLog> {
  const { id: _, user_id: _u, ...body } = saved.log
  const doc = await tx.put<Body>({ kind: 'food', uid, day: body.logged_on, at: body.logged_at, body })
  if (saved.own) {
    const { id, ...own } = saved.own
    const held = id ? await tx.byNumber<OwnBody>('own_food', id) : null
    // Without the person saying so it only follows from the entry.
    await tx[byHand ? 'put' : 'derive']<OwnBody>({ kind: 'own_food', uid: held?.uid, body: own })
  }
  await retire(tx, saved.retired)
  return answer(asRow(doc))
}

// The call as it would arrive at a server, filled in as the client fills it (stamp.ts).
const request = (data: unknown) => sentBody(stampFood(data ?? {})) as FoodRequest

export function foodApi(ctx: PhoneContext, fetch: FetchLike, version: string): Pick<Backend, 'foodAPI' | 'savedFoodsAPI'> {
  // One for the app: the limiter and the queue live in it. What it reads and keeps is refused like
  // any call once nobody is here, so a late answer makes no new database.
  const outside = createFoodFetch({
    fetch,
    now: () => ctx.now().getTime(),
    version,
    kept: {
      get: (key) => ctx.read((tx) => tx.kept(key)),
      put: (key, body, at) => ctx.write((tx) => tx.keep(key, body, at)),
      prune: (keep) => ctx.write((tx) => tx.prune(keep)),
    },
  })

  const today = () => instantToDay(ctx.now().toISOString())
  const dayAsked = (date: string | undefined) => {
    const day = date || today()
    refuseAs(dateRefusal(day))
    return day
  }

  const foodAPI: Backend['foodAPI'] = {
    list: async (date) => {
      const day = dayAsked(date)
      return ctx.read(async (tx) => foodByDay(await rowsBetween(tx, day, day), day).map(answer))
    },
    get: (id) => ctx.read(async (tx) => answer(accepted(getFood((await one(tx, id)).rows, id)))),
    log: async (data) => {
      const req = request(data)
      return ctx.write(async (tx) => {
        const clientId = typeof req.client_id === 'string' ? req.client_id : ''
        // The client id names the document, so a replay is found without reading the diary.
        const held = clientId ? await tx.get<Body>(clientId) : null
        const gone = new Set<string>()
        if (clientId && (await retired(tx, clientId))) gone.add(clientId)
        const rows = held?.kind === 'food' ? [asRow(held)] : []
        // A new row has no number yet: the store gives it as it is written.
        const saved = accepted(logFood(rows, await ownFoods(tx), gone, req, 0, 0, ctx.now().toISOString()))
        return saved.status === 200 ? answer(saved.log) : write(tx, saved, await freeUid(tx, clientId), !!req.own)
      })
    },
    update: async (id, data) => {
      const req = request(data)
      return ctx.write(async (tx) => {
        const { doc, rows } = await one(tx, id)
        const saved = accepted(updateFood(rows, await ownFoods(tx), id, req, 0, ctx.now().toISOString()))
        return write(tx, saved, doc!.uid, !!req.own)
      })
    },
    delete: (id) => ctx.write(async (tx) => {
      const { doc, rows } = await one(tx, id)
      const done = accepted(deleteFood(rows, id))
      await tx.delete(doc!.uid)
      await retire(tx, done.retired)
    }),
    stats: async (date) => {
      const day = dayAsked(date)
      return ctx.read(async (tx) => foodStats(await rowsBetween(tx, day, day), (await ctx.workouts(tx)).map((w) => w.body), day))
    },
    // Later days too, as the server: the rule cuts to the days asked for, a year at most.
    history: (days = FOOD_HISTORY_DAYS) => ctx.read(async (tx) =>
      foodHistory(await rowsBetween(tx, addDays(today(), -365)), today(), days)),
    usual: async (date, hour) => {
      const day = dayAsked(date)
      const at = hour !== undefined && Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : ctx.now().getHours()
      return ctx.read(async (tx) => accepted(usualFood(
        await rowsBetween(tx, addDays(day, 1 - USUAL_DAYS), day), await ownFoods(tx), { date: day, hour: at }, PHONE_USER_ID,
      )))
    },
    deleteOwn: (id) => ctx.write(async (tx) => {
      const doc = await tx.byNumber<OwnBody>('own_food', id)
      accepted(deleteOwnFood(doc ? [asOwn(doc)] : [], id))
      await tx.delete(doc!.uid)
    }),
    search: (q, limit) => outside.search(q, ctx.locale(), limit),
    barcode: (code) => outside.barcode(code, ctx.locale()),
  }

  const savedFoodsAPI: Backend['savedFoodsAPI'] = {
    list: () => ctx.read(async (tx) => savedFoods(await all<SavedBody, SavedFoodRow>(tx, 'favourite', asSaved))),
    create: async (data) => {
      const req = sentBody(data)
      return ctx.write(async (tx) => {
        const held = await all<SavedBody, SavedFoodRow>(tx, 'favourite', asSaved)
        const done = accepted(saveFood(held, req, 0, ctx.now().toISOString()))
        if (done.status === 200) return done.food
        const { id: _, ...body } = done.food
        return asSaved(await tx.put<SavedBody>({ kind: 'favourite', body }))
      })
    },
    delete: (id) => ctx.write(async (tx) => {
      const doc = await tx.byNumber<SavedBody>('favourite', id)
      accepted(deleteSavedFood(doc ? [asSaved(doc)] : [], id))
      await tx.delete(doc!.uid)
    }),
  }

  return { foodAPI, savedFoodsAPI }
}
