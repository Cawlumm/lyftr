import { readFileSync } from 'fs'
import { join } from 'path'
import { QUIET_PILL, SKY } from '../components/ui/objects/hues'
import { palettes } from './theme'

// Muted and secondary text are small print that must still be read: AA on every surface they
// sit on, both themes, every platform. (WCAG 2.x relative luminance; the same maths as
// packages/shared's alertContrast.test.ts, whose helpers are not exported.)
const AA = 4.5

const channel = (c: number) => {
  const v = c / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe.each(['light', 'dark'] as const)('%s palette', (mode) => {
  const p = palettes[mode]
  const cases = (['txMuted', 'txSecondary'] as const).flatMap((ink) =>
    (['base', 'raised', 'overlay', 'muted'] as const).map((surface) => [ink, surface] as const),
  )
  it.each(cases)('%s on %s is at least 4.5:1', (ink, surface) => {
    expect(contrast(p[ink], p[surface])).toBeGreaterThanOrEqual(AA)
  })
  it('secondary text is readable all the way up the sky', () => {
    for (const colour of SKY[mode]) expect(contrast(p.txSecondary, colour)).toBeGreaterThanOrEqual(AA)
  })
  it('a button that waits is readable', () => {
    expect(contrast(p.txSecondary, QUIET_PILL[mode])).toBeGreaterThanOrEqual(AA)
  })
  it('the main button and whatever is picked carry a readable label, held and pressed', () => {
    expect(contrast(p.ctaInk, p.cta)).toBeGreaterThanOrEqual(AA)
    expect(contrast(p.ctaInk, p.ctaHover)).toBeGreaterThanOrEqual(AA)
  })
  it('a quiet link is readable on every surface and on the sky', () => {
    for (const under of [p.base, p.raised, p.muted, ...SKY[mode]]) expect(contrast(p.teal, under)).toBeGreaterThanOrEqual(AA)
  })
  it('a bar, a picked control and a switch stand out from the page (WCAG 1.4.11)', () => {
    for (const mark of [p.series, p.cta, p.track]) expect(contrast(mark, p.base)).toBeGreaterThanOrEqual(3)
  })
  it('the white thumb of a switch that is off can be seen on its track', () => {
    expect(contrast('#ffffff', p.track)).toBeGreaterThanOrEqual(3)
  })
})

// One channel line inside one block of global.css, found by its selector, not by order.
const channelsIn = (css: string, selector: string, name: string) => {
  const open = css.indexOf(`${selector} {`)
  const block = css.slice(open, css.indexOf('}', open))
  return block.match(new RegExp(`--${name}:\\s*([\\d ]+);`))?.[1]
}

it('global.css matches the palettes, per block', () => {
  const css = readFileSync(join(__dirname, '../../global.css'), 'utf8')
  const channels = (hex: string) => rgb(hex).join(' ')
  const held = {
    'surface-base': 'base', 'surface-raised': 'raised', 'surface-overlay': 'overlay', 'surface-border': 'border', 'surface-muted': 'muted',
    'tx-primary': 'txPrimary', 'tx-secondary': 'txSecondary', 'tx-muted': 'txMuted', 'tx-inverse': 'txInverse',
    cta: 'cta', 'cta-hover': 'ctaHover', 'cta-ink': 'ctaInk',
  } as const
  for (const [mode, selector] of [['light', ':root'], ['dark', '.dark:root']] as const) {
    for (const [name, key] of Object.entries(held)) {
      expect([mode, name, channelsIn(css, selector, name)]).toEqual([mode, name, channels(palettes[mode][key])])
    }
  }
})
