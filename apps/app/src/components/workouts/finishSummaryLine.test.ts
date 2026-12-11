import { i18n } from '@lyftr/shared'
import { finishSummaryLine } from './finishSummaryLine'

const t = i18n.t.bind(i18n) as never

describe('finishSummaryLine (en)', () => {
  beforeAll(async () => { await i18n.changeLanguage('en') })

  it('shows duration, sets and grouped volume', () => {
    expect(finishSummaryLine(t, { minutes: 42, sets: 12, volume: 8450 }, 'lb')).toBe('42 min · 12 sets · 8,450 lb')
  })

  it('uses the singular for one set', () => {
    expect(finishSummaryLine(t, { minutes: 1, sets: 1, volume: 100 }, 'kg')).toBe('1 min · 1 set · 100 kg')
  })

  it('omits the volume when it is zero', () => {
    expect(finishSummaryLine(t, { minutes: 20, sets: 3, volume: 0 }, 'lb')).toBe('20 min · 3 sets')
  })

  it('omits the duration when it rounds to zero', () => {
    expect(finishSummaryLine(t, { minutes: 0, sets: 2, volume: 1600 }, 'lb')).toBe('2 sets · 1,600 lb')
  })
})
