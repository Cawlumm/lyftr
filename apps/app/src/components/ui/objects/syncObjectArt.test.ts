import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const appRoot = join(__dirname, '../../../..')
const script = join(appRoot, 'scripts/sync-object-art.mjs')

function fixture(files: string[]) {
  const base = mkdtempSync(join(tmpdir(), 'objart-'))
  const app = join(base, 'app')
  const src = join(base, 'src')
  mkdirSync(join(app, 'src/components/ui/objects'), { recursive: true })
  mkdirSync(src)
  copyFileSync(join(__dirname, 'index.ts'), join(app, 'src/components/ui/objects/index.ts'))
  for (const f of files) writeFileSync(join(src, f), 'x')
  return { app, src }
}
const run = (src: string, app: string) => spawnSync('node', [script, src, app], { encoding: 'utf8' })

describe('sync-object-art', () => {
  it('copies known files and writes static requires for exactly those', () => {
    const { app, src } = fixture(['calendar-check.webp', 'barbell.webp'])
    const r = run(src, app)
    expect(r.status).toBe(0)
    const out = readFileSync(join(app, 'src/components/ui/objects/images.ts'), 'utf8')
    expect(out).toContain("barbell: require('../../../../assets/objects/barbell.webp'),")
    expect(out).toContain("'calendar-check': require('../../../../assets/objects/calendar-check.webp'),")
    expect(out).not.toContain('kettlebell')
    expect(readFileSync(join(app, 'assets/objects/barbell.webp'), 'utf8')).toBe('x')
  })

  it('passes over the renders that have no place in the app', () => {
    const { app, src } = fixture(['barbell.webp', 'flame.webp'])
    expect(run(src, app).status).toBe(0)
    expect(readFileSync(join(app, 'src/components/ui/objects/images.ts'), 'utf8')).not.toContain('flame')
  })

  it('rejects an unknown file name and writes nothing', () => {
    const { app, src } = fixture(['barbell.webp', 'bogus.webp'])
    const r = run(src, app)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('bogus')
  })

  it('is deterministic: a second run leaves the output identical', () => {
    const { app, src } = fixture(['cable.webp', 'bench.webp'])
    run(src, app)
    const f = join(app, 'src/components/ui/objects/images.ts')
    const first = readFileSync(f, 'utf8')
    execFileSync('node', [script, src, app])
    expect(readFileSync(f, 'utf8')).toBe(first)
  })
})
