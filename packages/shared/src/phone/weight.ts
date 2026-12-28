// Weigh-ins on the phone (controllers/weight.go). weighIns.ts says what a save writes.
import './marker'
import type { Backend } from '../backend'
import type { WeightLog } from '../types'
import { instantToDay } from '../utils/dateUtils'
import { stampWeight } from '../utils/stamp'
import type { PhoneContext } from './context'
import { freeUid, sentBody, sentInstant } from './documents'
import { refusal, refuseAs } from './errors'
import { isDay, weightRefusal } from './limits'
import { retire, retired } from './retired'
import { PHONE_USER_ID } from './settings'
import type { Doc, Reader, Writer } from './store'
import { deleteWeight, logWeight, updateWeight, weighIns, weightStats, type SavedWeighIn, type WeighInRefusal } from './weighIns'

type Body = Omit<WeightLog, 'id' | 'user_id'>

const held = async (tx: Reader) => {
  const docs = await tx.list<Body>('weight')
  return { docs, logs: docs.map(asLog) }
}

const asLog = (doc: Doc<Body>): WeightLog => ({ ...doc.body, id: doc.n, user_id: PHONE_USER_ID })

const accepted = (answer: SavedWeighIn | WeighInRefusal): SavedWeighIn => {
  if ('code' in answer) throw refusal(answer.code)
  return answer
}

// What a save answered, written: the day's row, the others gone, their client ids retired.
async function write(tx: Writer, docs: Doc<Body>[], saved: SavedWeighIn, clientId?: string): Promise<WeightLog> {
  const same = docs.find((d) => d.n === saved.log.id)
  const { id: _, user_id: _u, ...body } = saved.log
  const doc = await tx.put<Body>({
    kind: 'weight', uid: same?.uid ?? (await freeUid(tx, clientId)), day: body.logged_on, at: body.logged_at,
    body: sentBody(body),
  })
  for (const other of docs) if (saved.removed.includes(other.n)) await tx.delete(other.uid)
  await retire(tx, saved.retired)
  return asLog(doc)
}

// The call as it would arrive, refused as the server would; then its moment as it is stored.
const request = (data: unknown, update = false) => {
  const body = sentBody(data)
  refuseAs(weightRefusal(body, update))
  return { ...body, logged_at: sentInstant(body.logged_at) }
}

export function weightApi(ctx: PhoneContext): Backend['weightAPI'] {
  return {
    list: async (params = {}) => {
      if (params.from && !isDay(params.from)) throw refusal('INVALID_FROM_DATE')
      if (params.to && !isDay(params.to)) throw refusal('INVALID_TO_DATE')
      return ctx.read(async (tx) => weighIns((await held(tx)).logs, params))
    },
    get: (id) => ctx.read(async (tx) => {
      const doc = await tx.byNumber<Body>('weight', id)
      if (!doc) throw refusal('ENTRY_NOT_FOUND')
      return asLog(doc)
    }),
    log: async (data) => {
      const body = request(stampWeight(data))
      return ctx.write(async (tx) => {
        const { docs, logs } = await held(tx)
        const gone = new Set<string>()
        if (body.client_id && (await retired(tx, body.client_id))) gone.add(body.client_id)
        // A new row has no number yet: the store gives it as it is written.
        const saved = accepted(logWeight(logs, gone, body, body.logged_on, 0, ctx.now().toISOString()))
        return saved.status === 200 ? saved.log : write(tx, docs, saved, body.client_id)
      })
    },
    update: async (id, data) => {
      const body = request(stampWeight(data), true)
      return ctx.write(async (tx) => {
        const { docs, logs } = await held(tx)
        return write(tx, docs, accepted(updateWeight(logs, id, body, body.logged_on, ctx.now().toISOString())))
      })
    },
    delete: (id) => ctx.write(async (tx) => {
      const { docs, logs } = await held(tx)
      const answer = deleteWeight(logs, id)
      if ('code' in answer) throw refusal(answer.code)
      for (const doc of docs) if (answer.removed.includes(doc.n)) await tx.delete(doc.uid)
      await retire(tx, answer.retired)
    }),
    stats: () => ctx.read(async (tx) => weightStats((await held(tx)).logs, instantToDay(ctx.now().toISOString()))),
  }
}
