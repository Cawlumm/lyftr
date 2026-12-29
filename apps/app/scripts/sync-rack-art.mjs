// Copies the plate pictures from the folder they are rendered into over the ones the app has. All of
// them are rendered again under the same names, so taking new ones is this one step:
//   node scripts/sync-rack-art.mjs [the folder that holds gym/, rack/ and lift/] [the folder that holds the lifts' lift/]
// The pictures of the lifts (stacks, gear, the figure) have a folder of their own, which is asked first.
import { readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readOptional } from './readOptional.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(process.argv[2] ?? join(root, '../../.claude/work/redesign/v2/r3/12-plate/final/app'))
const lifts = resolve(process.argv[3] ?? join(root, '../../.claude/work/redesign/v2/r3/14-lifts/final/app'))
// Every picture is read before the first is written, so a missing one leaves the app as it was.
const files = ['gym', 'rack', 'lift'].flatMap((set) =>
  readdirSync(join(root, 'assets', set)).map((name) => {
    const shared = join(src, set, name)
    return { from: shared, bytes: readOptional(join(lifts, set, name)) ?? readOptional(shared), to: join(root, 'assets', set, name) }
  }))
const missing = files.filter((f) => !f.bytes)
if (missing.length) {
  console.error(`not found: ${missing.map((f) => f.from).join(', ')}`)
  process.exit(1)
}
for (const f of files) writeFileSync(f.to, f.bytes)
console.log(`synced ${files.length} pictures`)
