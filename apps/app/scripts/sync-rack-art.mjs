// Copies the plate pictures of Home's rack and of Progress from the redesign's kit into assets/rack
// and assets/lift. They are redrawn now and then under the same names and sizes, so taking the new
// ones is this one step:
//   node scripts/sync-rack-art.mjs [the kit folder that holds plates/ and img/]
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(process.argv[2] ?? join(root, '../../.claude/work/redesign/v2/r3/kit'))
const SETS = {
  rack: { plates: ['flat-bright', 'flat-dark', 'flat-blue', 'flat-cream', 'flat-pale', 'flat-night'] },
  lift: {
    plates: [
      'load-45', 'load-35', 'load-25', 'load-10', 'load-5', 'load-2.5', 'load-1.25', 'set-bright', 'set-dark',
      'wide-bright', 'wide-dark', 'wide-blue', 'wide-cream', 'wide-pale', 'post', 'disc-bright', 'disc-cream', 'disc-blue', 'disc-dark', 'num-bright', 'num-cream',
    ],
    img: ['bead-bright', 'bead-cream', 'slab-bright', 'slab-pale', 'slab-night', 'pin'],
  },
}

const files = Object.entries(SETS).flatMap(([to, from]) =>
  Object.entries(from).flatMap(([folder, names]) => names.map((n) => ({ to, from: join(src, folder, `${n}.webp`), name: `${n}.webp` }))))
const missing = files.filter((f) => !existsSync(f.from))
if (missing.length) {
  console.error(`not found: ${missing.map((f) => f.from).join(', ')}`)
  process.exit(1)
}
for (const f of files) {
  mkdirSync(join(root, 'assets', f.to), { recursive: true })
  copyFileSync(f.from, join(root, 'assets', f.to, f.name))
}
console.log(`synced ${files.length} pictures`)
