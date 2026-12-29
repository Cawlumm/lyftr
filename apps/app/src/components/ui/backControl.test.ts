import { readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'

const APP = join(__dirname, '../../..')
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })

// Back was an arrow on some pages and a chevron on others, at different places.
describe('the way back', () => {
  it('is drawn with the chevron on every page', () => {
    const arrows = [...sources(join(APP, 'src')), ...sources(join(APP, 'app'))].filter((f) => /\bArrowLeft\b[^\n]*from '[^']*icons'|icon=\{ArrowLeft\}|<ArrowLeft\b/.test(readFileSync(f, 'utf8')))
    expect(arrows).toEqual([])
  })
})
