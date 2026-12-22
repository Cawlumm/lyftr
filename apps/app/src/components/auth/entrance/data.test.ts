import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BRAND_FILES } from '../../ui/brand'
import { ENTRANCE } from './entranceData'
import { ENTRANCE_EVENTS } from './entranceEvents'
import { curve, offsetAt, valueAt } from './pose'
import { bloomAt, headlineAt } from './reactions'

const appRoot = join(__dirname, '../../../..')

describe('the entrance’s data', () => {
  it('is what the sync script makes of entrance.json', () => {
    const app = mkdtempSync(join(tmpdir(), 'entrance-'))
    for (const dir of ['src/components/ui/brand', 'src/components/auth/entrance', 'assets/brand/entrance']) mkdirSync(join(app, dir), { recursive: true })
    copyFileSync(join(appRoot, 'src/components/ui/brand/index.ts'), join(app, 'src/components/ui/brand/index.ts'))
    for (const f of Object.values(BRAND_FILES)) writeFileSync(join(app, `assets/brand/${f}.webp`), 'x')
    copyFileSync(join(appRoot, 'assets/brand/entrance/entrance.json'), join(app, 'assets/brand/entrance/entrance.json'))
    execFileSync('node', [join(appRoot, 'scripts/sync-brand-art.mjs'), app])
    for (const f of ['entranceData.ts', 'entranceEvents.ts']) expect(readFileSync(join(app, 'src/components/auth/entrance', f), 'utf8')).toBe(readFileSync(join(__dirname, f), 'utf8'))
  })

  const rising = (times: readonly number[]) => times.every((t, i) => i === 0 || t > times[i - 1])

  it('has times that rise', () => {
    expect(rising(ENTRANCE.frames.map((f) => f[0]))).toBe(true)
    for (const keys of [...Object.values(ENTRANCE.path), ENTRANCE.shadow, ENTRANCE.foot.fade, ENTRANCE.skid]) expect(rising(keys.map((k) => k[0]))).toBe(true)
    const { landMs, skidMs, stopMs, hiMs, stillMs, endMs } = ENTRANCE_EVENTS
    expect(rising([0, landMs, skidMs, stopMs, hiMs, stillMs, endMs])).toBe(true)
  })

  it('has every piece inside its sheet, and in as many windows as are mounted', () => {
    for (const [sheet, x, y, w, h] of ENTRANCE.pieces) {
      const [width, height] = ENTRANCE.sheets[sheet]
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0)
      expect(x + w).toBeLessThanOrEqual(width)
      expect(y + h).toBeLessThanOrEqual(height)
    }
    for (const [ms, list] of ENTRANCE.frames) {
      ENTRANCE.slots.forEach((count, sheet) => expect(list.filter((i) => ENTRANCE.pieces[i][0] === sheet).length).toBeLessThanOrEqual(count))
      // The run sheet is let go: nothing after that may ask for it.
      if (ms >= ENTRANCE.dropRunMs) expect(list.every((i) => ENTRANCE.pieces[i][0] === 1)).toBe(true)
    }
  })

  it('ends on the still, at rest in its place', () => {
    const [ms, list] = ENTRANCE.frames[ENTRANCE.frames.length - 1]
    expect(ms).toBe(ENTRANCE_EVENTS.stillMs)
    expect(list).toEqual([])
    const rest = offsetAt(ENTRANCE_EVENTS.endMs)
    expect(rest.x).toBeCloseTo(0, 6)
    expect(rest.y).toBeCloseTo(0, 6)
    expect(rest.k).toBeCloseTo(1, 6)
  })

  it('eases between keys without going past them', () => {
    const c = curve([[0, 0], [100, 1], [200, 1], [300, 0]])
    for (let ms = 0; ms <= 300; ms += 5) {
      expect(valueAt(c, ms)).toBeGreaterThanOrEqual(0)
      expect(valueAt(c, ms)).toBeLessThanOrEqual(1)
    }
    expect(valueAt(c, 150)).toBe(1)
  })

  it('leaves the page as it was before and after it', () => {
    for (const clock of [-1, 0, ENTRANCE_EVENTS.endMs]) {
      expect(Math.abs(headlineAt(clock).x) + Math.abs(headlineAt(clock).y)).toBe(0)
      expect(bloomAt(clock).opacity).toBe(0)
    }
    // And a few px at most on the way.
    for (let ms = 0; ms < ENTRANCE_EVENTS.endMs; ms += 10) expect(Math.max(Math.abs(headlineAt(ms).x), Math.abs(headlineAt(ms).y))).toBeLessThanOrEqual(8)
  })
})
