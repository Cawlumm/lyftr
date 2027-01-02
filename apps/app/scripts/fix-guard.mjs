// Refuses a fix over the air that must not go out that way (docs/guides/updates.md):
//   node apps/app/scripts/fix-guard.mjs <commit or tag of the store build>
// Run from a checkout with full history. It writes nothing and asks nobody.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { PHONE_DATABASE, digest, phoneDatabase } = createRequire(import.meta.url)('./fix-parts.js')
const root = fileURLToPath(new URL('../../..', import.meta.url))
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const refuse = (why) => { console.error(`This fix must not go out over the air: ${why}`); process.exit(1) }

const build = process.argv[2]
if (!build || build.startsWith('-')) refuse('name the commit or tag that the store build was made from.')

let commit
try { commit = git('rev-parse', '--verify', '--quiet', `${build}^{commit}`).trim() } catch { refuse(`${build} is not a commit here.`) }
try { git('merge-base', '--is-ancestor', commit, 'HEAD') } catch {
  refuse(`it does not contain ${build}. A fix is made on top of what the phones have.`)
}
let before
try { before = git('show', `${commit}:${PHONE_DATABASE}`) } catch { refuse(`${build} has no ${PHONE_DATABASE}.`) }
if (digest(before) !== phoneDatabase()) {
  refuse(`${PHONE_DATABASE} differs from ${build}. A fix that changes the phone's database cannot be taken back. Send it through the store.`)
}
console.log(`The phone's database is the same as in ${build} (${commit.slice(0, 8)}).`)
