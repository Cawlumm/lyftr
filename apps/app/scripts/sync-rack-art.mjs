// Copies the plate pictures of Home's rack from the redesign's kit into assets/rack. They are
// redrawn now and then under the same names and sizes, so taking the new ones is this one step:
//   node scripts/sync-rack-art.mjs [folder with the pictures]
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = resolve(process.argv[2] ?? join(root, '../../.claude/work/redesign/v2/r3/kit/plates'))
const NAMES = ['flat-bright', 'flat-dark', 'flat-blue', 'flat-cream', 'flat-pale', 'flat-night']

const missing = NAMES.filter((n) => !existsSync(join(src, `${n}.webp`)))
if (missing.length) {
  console.error(`not found in ${src}: ${missing.join(', ')}`)
  process.exit(1)
}
mkdirSync(join(root, 'assets/rack'), { recursive: true })
for (const n of NAMES) copyFileSync(join(src, `${n}.webp`), join(root, 'assets/rack', `${n}.webp`))
console.log(`synced ${NAMES.join(', ')}`)
