import { act, renderHook } from '@testing-library/react-native'
import { revealOffset, useRevealNext } from './useRevealNext'

describe('revealOffset', () => {
  it('keeps the row clear of what lies over the foot of the list', () => {
    expect(revealOffset({ top: 340, bottom: 380, offset: 0, height: 400 })).toBeNull()
    expect(revealOffset({ top: 340, bottom: 380, offset: 0, height: 400 }, 12, 28)).toBe(8)
  })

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

// Where things are on the screen, as the views themselves answer: a list from y 150 that is 400 tall, its
// content scrolled up by 100, so the top of the content is at 50.
describe('useRevealNext', () => {
  const at = (y: number, height: number) => ({ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, y, 390, height) })
  const reveal = async (next: ReturnType<typeof at> | null) => {
    const scrollTo = jest.fn()
    const scroll = { current: { scrollTo, getNativeScrollRef: () => at(150, 400) } }
    const { result } = await renderHook(() => useRevealNext(scroll as never))
    result.current.topRef.current = at(50, 0) as never
    result.current.nextRef.current = next as never
    await act(async () => {
      result.current.reveal()
      // The two frames it waits for the tick to be laid out.
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r))
    })
    return scrollTo
  }

  it('scrolls to a set the rest timer covers, by the place it really has', async () => {
    // It ends at 610 on the screen, 60 under the list's end: 100 + 60 + the margin.
    expect(await reveal(at(560, 50))).toHaveBeenCalledWith({ y: 172, animated: true })
  })

  it('leaves the list alone when the set is in view, or is not there', async () => {
    expect(await reveal(at(300, 50))).not.toHaveBeenCalled()
    expect(await reveal(null)).not.toHaveBeenCalled()
  })
})
