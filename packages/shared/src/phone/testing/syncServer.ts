import '../marker'
import type { SyncAnswer, SyncDoc, SyncRequest } from '../../backend'

// A server for tests that does what docs/guides/sync.md says and no more: it keeps what came under
// the next number and never merges. The real one is backend/phonesync; scripts/sync-check.mjs runs the
// phone's store against that.

interface Log { epoch: string; push: string; parcels: { seq: number; docs: SyncDoc[] }[]; seq: number }

export function syncServer() {
  let made = 0
  let log: Log | null = null
  const epoch = () => `epoch-${++made}`
  const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
  const server = {
    requests: [] as SyncRequest[],
    /** Called before a request is answered; a throw is the answer. */
    before: null as ((request: SyncRequest) => void) | null,
    /** How many parcels one answer holds. */
    page: 100,
    refuse: (status: number, code: string, params?: Record<string, unknown>) =>
      Object.assign(new Error(code), { response: { status, data: { error: code, code, params } } }),
    send: async (asked: SyncRequest): Promise<SyncAnswer | null> => {
      const request = copy(asked)
      server.requests.push(request)
      server.before?.(request)
      const docs = request.docs ?? []
      let held = log?.seq ?? 0
      let seen = held
      if (docs.length) {
        log ??= { epoch: epoch(), push: '', parcels: [], seq: 0 }
        if (log.push !== request.push) {
          log.push = request.push!
          log.parcels.push({ seq: ++log.seq, docs })
        } else held--
        seen = log.seq - 1
      }
      if ((request.epoch === log?.epoch && request.after > held) || (request.epoch && !log)) {
        log ??= { epoch: '', push: '', parcels: [], seq: 0 }
        log.epoch = epoch()
      }
      const after = request.epoch === (log?.epoch ?? '') ? request.after : 0
      if (!log || (!docs.length && request.epoch === log.epoch && seen <= after)) return null
      const parcels = log.parcels.filter((p) => p.seq > after && p.seq <= seen)
      const page = parcels.slice(0, server.page)
      const more = page.length < parcels.length
      return copy({ epoch: log.epoch, seq: more ? page[page.length - 1].seq : log.seq, more, parcels: page.map((p) => p.docs) })
    },
    /** Only the last version of each document, none under a lower number than it had. */
    tidy: () => {
      const last = new Map<string, string>()
      for (const d of log!.parcels.flatMap((p) => p.docs)) if (d.edited_at > (last.get(d.uid) ?? '')) last.set(d.uid, d.edited_at)
      log!.parcels = log!.parcels.map((p) => ({ ...p, docs: p.docs.filter((d) => d.edited_at === last.get(d.uid)) })).filter((p) => p.docs.length)
    },
    /** What `lyftr-api sync-restored` does after a backup was put back. */
    restored: () => { if (log) log.epoch = epoch() },
    save: () => { const kept = copy(log); return () => { log = copy(kept) } },
  }
  return server
}
