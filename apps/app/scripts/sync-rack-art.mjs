// Copies the plate pictures from the folder they are rendered into over the ones the app has. All of
// them come from one model and are redrawn under the same names, so taking new ones is this one step:
//   node scripts/sync-rack-art.mjs [the folder that holds gym/, rack/ and lift/]
import { copyFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(process.argv[2] ?? join(root, '../../.claude/work/redesign/v2/r3/12-plate/final/app'))
const files = ['gym', 'rack', 'lift'].flatMap((set) =>
  readdirSync(join(root, 'assets', set)).map((name) => ({ from: join(src, set, name), to: join(root, 'assets', set, name) })))
const missing = files.filter((f) => !existsSync(f.from))
if (missing.length) {
  console.error(`not found: ${missing.map((f) => f.from).join(', ')}`)
  process.exit(1)
}
for (const f of files) copyFileSync(f.from, f.to)
console.log(`synced ${files.length} pictures`)
