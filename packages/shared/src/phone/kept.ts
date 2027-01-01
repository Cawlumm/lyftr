// What Pro keeps with the account, as phone documents like any other (docs/guides/phone.md).
import './marker'
import type { Backend } from '../backend'
import { QUIET, type KeptDoc } from '../pro/goals/kept'
import type { PhoneContext } from './context'

export function keptApi(ctx: PhoneContext): Backend['keptAPI'] {
  return {
    list: (kind) => ctx.read(async (tx) => (await tx.list(kind)).map(
      (d) => ({ uid: d.uid, kind, day: d.day, body: d.body, edited_at: d.edited_at }))),
    put: (docs) => ctx.write(async (tx) => {
      const ignored: string[] = []
      for (const { uid, kind, day, body, edited_at } of docs) {
        const held = await tx.get(uid)
        if (edited_at === QUIET) {
          if (!held) await tx.derive({ uid, kind, day, body })
        } else if (held && edited_at && held.edited_at > edited_at) {
          if (JSON.stringify(held.body) !== JSON.stringify(body)) ignored.push(uid)
        } else await tx.put({ uid, kind, day, body, edited_at })
      }
      return { ignored }
    }),
  }
}
