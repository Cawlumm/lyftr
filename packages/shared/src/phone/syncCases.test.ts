import type { SyncDoc } from '../backend'
import merge from './cases/syncMerge.json'
import phones from './cases/syncPhones.json'
import { difference } from './cases/runner'
import { Store, UNSENT, type Doc, type Kind } from './store'
import { phoneSync } from './sync'
import { receive } from './syncMerge'
import { toSync } from './syncText'
import { nodeSource } from './testing/nodeDriver'
import { syncServer } from './testing/syncServer'
import { tempDir } from './testing/temp'

const temp = tempDir()

const place = (store: Store, doc: SyncDoc, unsent: 0 | 1) =>
  store.write((tx) => tx.place({ ...doc, kind: doc.kind as Kind } as Omit<Doc<unknown>, 'n'>, unsent))
const all = async (store: Store) => (await store.read((tx) => tx.every())).map(toSync).sort((a, b) => (a.uid < b.uid ? -1 : 1))

describe('shared cases: syncMerge', () => {
  it('has cases', () => expect(merge.rule === 'syncMerge' && merge.cases.length).toBeTruthy())
  it.each(merge.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const store = new Store(nodeSource(temp(`${merge.cases.indexOf(c)}.db`)))
    // What a phone that joins holds is its own, on no server yet.
    const joining = 'joining' in c.input
    for (const doc of c.input.held) await place(store, doc as SyncDoc, joining ? UNSENT.waiting : UNSENT.taken)
    await store.write((tx) => receive(tx, c.input.came as SyncDoc[], joining))
    expect(difference(await all(store), c.answer)).toBeNull()
    await store.close()
  })
})

interface Step { do: string; phone?: number; uid?: string; at?: string; body?: string }

describe('shared cases: syncPhones', () => {
  it.each(phones.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const server = syncServer()
    let restore = () => {}
    const here = Array.from({ length: c.input.phones }, (_, i) => {
      const store = new Store(nodeSource(temp(`${phones.cases.indexOf(c)}-${i}.db`)))
      return { store, sync: phoneSync(store, () => new Date()) }
    })
    for (const step of c.input.steps as Step[]) {
      const phone = here[step.phone ?? 0]
      if (step.do === 'edit' || step.do === 'remove') {
        const gone = step.do === 'remove'
        await place(phone.store, {
          uid: step.uid!, kind: 'note', day: null, at: null, edited_at: step.at!, deleted_at: gone ? step.at! : null, body: gone ? null : { text: step.body },
        }, UNSENT.waiting)
      } else if (step.do === 'visit') await phone.sync.run('me', server.send)
      else if (step.do === 'lost') {
        // The server did its part and the answer never came.
        await phone.sync.run('me', async (request) => {
          const answer = await server.send(request)
          if (request.docs) throw new Error('no signal')
          return answer
        }).catch(() => {})
      } else if (step.do === 'tidy') server.tidy()
      else if (step.do === 'save') restore = server.save()
      else if (step.do === 'restore') restore()
      else throw new Error(step.do)
    }
    for (const { store } of here) {
      const got = Object.fromEntries((await all(store)).map((d) => [d.uid, { edited_at: d.edited_at, body: d.body ? d.body.text : null }]))
      expect(difference(got, c.answer)).toBeNull()
      await store.close()
    }
  })
})

