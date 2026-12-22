import { revealOffset } from './useRevealNext'

describe('revealOffset', () => {
  const view = { offset: 100, height: 200 }

  it('stays put when the whole row is in view', () => {
    expect(revealOffset({ ...view, top: 150, bottom: 200 })).toBeNull()
  })

  it('scrolls down just far enough to clear the rest timer', () => {
    expect(revealOffset({ ...view, top: 290, bottom: 340 })).toBe(152)
  })

  it('scrolls up when the how-to above folded and took the row with it', () => {
    expect(revealOffset({ ...view, top: 40, bottom: 90 })).toBe(28)
    expect(revealOffset({ ...view, top: 5, bottom: 55 })).toBe(0)
  })
})
