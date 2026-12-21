import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { BRAND_FILES } from './index'

const appRoot = join(__dirname, '../../../..')
const script = join(appRoot, 'scripts/sync-brand-art.mjs')

function fixture(skip?: string) {
  const app = mkdtempSync(join(tmpdir(), 'brandart-'))
  mkdirSync(join(app, 'src/components/ui/brand'), { recursive: true })
  mkdirSync(join(app, 'assets/brand'), { recursive: true })
  copyFileSync(join(__dirname, 'index.ts'), join(app, 'src/components/ui/brand/index.ts'))
  for (const f of Object.values(BRAND_FILES)) if (f !== skip) writeFileSync(join(app, `assets/brand/${f}.webp`), 'x')
  return app
}

describe('sync-brand-art', () => {
  it('writes a static require for every registered key, and the checked-in file matches', () => {
    const app = fixture()
    const r = spawnSync('node', [script, app], { encoding: 'utf8' })
    expect(r.status).toBe(0)
    const out = readFileSync(join(app, 'src/components/ui/brand/images.ts'), 'utf8')
    expect(out).toBe(readFileSync(join(__dirname, 'images.ts'), 'utf8'))
    expect(out).toContain("logoMark: require('../../../../assets/brand/logo-mark.webp'),")
  })

  it('fails and names a missing file', () => {
    const r = spawnSync('node', [script, fixture('mascot-buddy-lift')], { encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('mascot-buddy-lift')
  })

  it('is deterministic', () => {
    const app = fixture()
    execFileSync('node', [script, app])
    const f = join(app, 'src/components/ui/brand/images.ts')
    const first = readFileSync(f, 'utf8')
    execFileSync('node', [script, app])
    expect(readFileSync(f, 'utf8')).toBe(first)
  })
})
