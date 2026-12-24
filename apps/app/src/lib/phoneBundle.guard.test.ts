import { readFileSync } from 'fs'
import { join } from 'path'
import { codeOf, offenders, sourcesIn } from '../testing/sourceScan'

// The web bundle carries nothing of the phone's data (docs/guides/phone.md): Metro takes
// src/phone/index.web.ts there, the shared package does not export its phone folder, and nobody
// else reaches into either. CI greps the export for the marker, for what reading the source misses.
const root = join(__dirname, '..', '..', '..', '..')
const shared = '../../packages/shared/src'

// Every way of naming another module: from (import and export), import(), require(), a bare import.
const naming = (path: string) => new RegExp(`(\\bfrom|\\bimport|\\brequire)\\s*\\(?\\s*['"\`]${path}`)

it('only the phone folder itself imports the shared phone code', () => {
  expect(offenders([naming("@lyftr/shared[^'\"`]*phone")]).filter((p) => !p.startsWith('src/phone/') || p.endsWith('.web.ts'))).toEqual([])
})

it('nothing in the shared package outside its phone folder reaches into it', () => {
  const found = offenders([naming("[^'\"`]*/phone(['\"`/])")], new Set(), [shared])
  expect(found.filter((p) => !p.startsWith(`${shared}/phone/`))).toEqual([])
})

it('only lib/lyftr picks who answers, and takes nothing but the folder itself', () => {
  expect(offenders([naming("\\.[./]*/phone['\"`]")], new Set(['src/lib/lyftr.ts']))).toEqual([])
  expect(offenders([naming("\\.[./]*/phone/")]).filter((p) => !p.startsWith('src/phone/'))).toEqual([])
})

it('the web side of the folder names no module but the type it needs', () => {
  const named = codeOf('src/phone/index.web.ts').split('\n').filter((line) => /\bfrom\s*['"`]|\b(import|require)\s*\(|^\s*import\s*['"`]/.test(line))
  expect(named).toEqual(["import type { Phone } from '@lyftr/shared'"])
})

// A module of the phone's that reaches the web brings the marker with it.
it('every module of the phone folders carries the marker CI looks for', () => {
  const marker = 'lyftr-phone-only'
  expect(codeOf(`${shared}/phone/marker.ts`)).toContain(marker)
  const unmarked = [...sourcesIn('src/phone'), ...sourcesIn(`${shared}/phone`)]
    .filter((p) => !p.endsWith('.web.ts') && !p.startsWith(`${shared}/phone/cases/`) && !p.endsWith('/marker.ts'))
    .filter((p) => !/^import ['"](\.\/|(\.\.\/)+|@lyftr\/shared\/src\/phone\/)marker['"]$/m.test(codeOf(p)))
  expect(unmarked).toEqual([])
  expect(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')).toMatch(new RegExp(`grep [^\n]*${marker}[^\n]*apps/app/dist`))
})
