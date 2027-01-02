import { execFileSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type * as Web from './figureFor.web'
import { BY_UID, FIGURES } from './figures.generated'

const app = join(__dirname, '../../..')

// As the export has it: __DEV__ is false there, and the dev server's branch is gone.
const web = (): typeof Web => {
  const was = __DEV__
  let mod!: typeof Web
  Object.assign(global, { __DEV__: false })
  try { jest.isolateModules(() => { mod = require('./figureFor.web') }) } finally { Object.assign(global, { __DEV__: was }) }
  return mod
}

describe('the figures in a browser', () => {
  const { figureFor, picturesOf } = web()
  const uri = (p: unknown) => (p as { uri: string } | undefined)?.uri

  // Fails when a figure was added or redrawn without the list: run node scripts/web-figures.mjs write.
  it('are all there under the names the list gives, each the same file as the phone\'s', () => {
    const out = mkdtempSync(join(tmpdir(), 'figures-'))
    try {
      execFileSync('node', [join(app, 'scripts/web-figures.mjs'), 'copy', out])
      for (const [uid, slug] of Object.entries(BY_UID)) {
        const pictures = picturesOf(figureFor({ uid })!)
        const same = (made: string | undefined, file: string) => expect(readFileSync(join(out, made!.split('/').pop()!)).equals(readFileSync(join(app, 'assets/figures', file)))).toBe(true)
        same(uri(pictures.row), `row/${slug}.webp`)
        same(uri(pictures.still), `still/${slug}.webp`)
        const moving = ['avif', 'webp'].map((e) => `${slug}.${e}`).find((f) => existsSync(join(app, 'assets/figures', f)))
        if (moving) same(uri(pictures.moving), moving)
        expect(!!pictures.moving).toBe('moving' in FIGURES[slug])
      }
    } finally { rmSync(out, { recursive: true }) }
  })
  it('come only for an exercise of the catalogue', () => {
    const uid = Object.keys(BY_UID)[0]
    expect(figureFor({ uid })).toBeTruthy()
    for (const none of [{ uid, is_custom: true }, { uid: '11111111-2222-4333-8444-555555555555' }, {}, undefined]) expect(figureFor(none)).toBeUndefined()
  })
  it('come by name for every move of the goal plans', () => {
    const names = readFileSync(join(app, 'src/components/goals/figures.tsx'), 'utf8').match(/FIGURE: Record<Move, FigureName> = \{([^}]*)\}/)![1].match(/'[^']+'/g)!
    expect(names).toHaveLength(15)
    for (const name of names) expect(uri(picturesOf(name.slice(1, -1) as Web.FigureName).still)).toMatch(/^\/assets\/figures\/[0-9a-f]{8}-still\.webp$/)
  })
})
