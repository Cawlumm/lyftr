import { i18n } from '@lyftr/shared'
import { platesFor, reached, THINGS } from './heights'
import { OUTLINES } from './outlines'
import { stageOf } from './stage'

const at = THINGS.map(platesFor)

describe('what he passes on the way up', () => {
  it('the first within two weeks at two or three workouts a week', () => expect(at[0]).toBe(4))

  it('the next is never far: 18 workouts at the most, but for two, up to 300', () => {
    const gaps = at.slice(1).map((n, i) => ({ to: n, gap: n - at[i] })).filter((g) => g.to <= 300)
    expect(Math.max(...gaps.map((g) => g.gap))).toBeLessThanOrEqual(23)
    expect(gaps.filter((g) => g.gap > 18).map((g) => g.to)).toEqual([167, 273])
    expect(Math.min(...gaps.map((g) => g.gap))).toBeGreaterThan(0)
  })

  it('counts down to the next one and starts again on the day it is reached', () => {
    expect(reached(0)).toMatchObject({ last: undefined, next: { key: 'step' }, more: 4 })
    expect(reached(16)).toMatchObject({ last: { key: 'table' }, next: { key: 'counter' }, more: 1 })
    expect(reached(17)).toMatchObject({ last: { key: 'counter' }, next: { key: 'car' }, more: 10 })
    expect(reached(5000)).toEqual({ last: { key: 'board27', cm: 2700 }, more: 0 })
  })

  it.each(['en', 'es'])('each has a name in %s, and an outline as high as it is', async (lang) => {
    await i18n.changeLanguage(lang)
    for (const thing of THINGS) {
      expect(i18n.exists(`stack.things.${thing.key}`)).toBe(true)
      expect(OUTLINES[thing.key].w).toBeGreaterThan(0)
    }
    await i18n.changeLanguage('en')
  })
})

describe('the picture', () => {
  const box = { width: 175, height: 300, cx: 55, most: 104 }

  it('is true to height: his soles and the top of the next thing on one scale', () => {
    for (const plates of [1, 5, 12, 17, 40, 150, 299]) {
      const s = stageOf({ plates, ...box })
      expect((s.base - s.top) / s.scale).toBeCloseTo(plates * 5.5, 0)
    }
  })

  it('always has room for him and for the next thing', () => {
    for (let plates = 0; plates <= 600; plates++) {
      const s = stageOf({ plates, ...box })
      expect(s.top - s.tall).toBeGreaterThanOrEqual(0)
      if (s.next) expect(s.base - s.next.cm * s.scale).toBeGreaterThanOrEqual(0)
    }
  })

  it('stays still until he passes something, then pulls back', () => {
    expect(stageOf({ plates: 16, ...box }).scale).toBe(stageOf({ plates: 14, ...box }).scale)
    expect(stageOf({ plates: 17, ...box }).scale).toBeLessThan(stageOf({ plates: 16, ...box }).scale)
    // The plate that takes him there is still seen from where he was.
    expect(stageOf({ plates: 17, seen: 16, ...box }).scale).toBe(stageOf({ plates: 16, ...box }).scale)
  })
})
