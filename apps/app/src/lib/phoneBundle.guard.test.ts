import { readFileSync } from 'fs'
import { join } from 'path'
import { offenders } from '../testing/sourceScan'

// The web bundle carries nothing of the phone's data (docs/guides/phone.md): Metro takes
// src/phone/index.web.ts there, the shared package does not export its phone folder, and nobody
// else reaches into either.
const root = join(__dirname, '..', '..', '..', '..')
const importOf = (path: string) => new RegExp(`(from|import|require)\\s*\\(?\\s*['"]${path}`)

it('only the phone folder itself imports the shared phone code', () => {
  expect(offenders([importOf("@lyftr/shared[^'\"]*phone")]).filter((p) => !p.startsWith('src/phone/') || p.endsWith('.web.ts'))).toEqual([])
})

it('only lib/lyftr picks who answers', () => {
  expect(offenders([importOf("\\.[./]*/phone['\"/]")], new Set(['src/lib/lyftr.ts']))).toEqual([])
})

it('neither the shared package nor the web side of the folder pulls it in', () => {
  const index = readFileSync(join(root, 'packages/shared/src/index.ts'), 'utf8')
  expect(index).not.toMatch(/from '\.\/phone/)
  const web = readFileSync(join(root, 'apps/app/src/phone/index.web.ts'), 'utf8')
  expect(web.match(/^import .*$/gm)).toEqual(["import type { Phone } from '@lyftr/shared'"])
})
