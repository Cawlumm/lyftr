// Copies the plate pictures from the folder they are rendered into over the ones the app has. All of
// them are rendered again under the same names, so taking new ones is this one step:
//   node scripts/sync-rack-art.mjs [the folder that holds gym/, rack/ and lift/] [the folder that holds the lifts' lift/]
// The pictures of the lifts (stacks, gear, the figure) have a folder of their own, which is asked first.
import { copyFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(process.argv[2] ?? join(root, '../../.claude/work/redesign/v2/r3/12-plate/final/app'))
const lifts = resolve(process.argv[3] ?? join(root, '../../.claude/work/redesign/v2/r3/14-lifts/final/app'))
const files = ['gym', 'rack', 'lift'].flatMap((set) =>
  readdirSync(join(root, 'assets', set)).map((name) => {
    const own = join(lifts, set, name)
    return { from: existsSync(own) ? own : join(src, set, name), to: join(root, 'assets', set, name) }
  }))
const missing = files.filter((f) => !existsSync(f.from))
if (missing.length) {
  console.error(`not found: ${missing.map((f) => f.from).join(', ')}`)
  process.exit(1)
}
for (const f of files) copyFileSync(f.from, f.to)
console.log(`synced ${files.length} pictures`)
