import '../marker'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

/** A folder a test file's databases live in, removed when its tests are done. */
export function tempDir(): (name: string) => string {
  const dir = mkdtempSync(join(tmpdir(), 'lyftr-phone-'))
  let n = 0
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  return (name) => join(dir, `${++n}-${name}`)
}
