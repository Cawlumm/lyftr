import { useCallback, useRef, type ComponentRef, type RefObject } from 'react'
import type { ScrollViewInstance, View } from 'react-native'

type ViewRef = ComponentRef<typeof View>

const MARGIN = 12

/** The scroll offset that shows all of `top..bottom` (content coordinates), or null when it already does. */
export function revealOffset({ top, bottom, offset, height }: { top: number; bottom: number; offset: number; height: number }, above = MARGIN, below = MARGIN): number | null {
  if (top - above < offset) return Math.max(0, top - above)
  if (bottom + below > offset + height) return bottom + below - height
  return null
}

const inWindow = (view: { measureInWindow: ViewRef['measureInWindow'] } | null | undefined) =>
  new Promise<{ y: number; height: number } | null>((resolve) => {
    if (!view) resolve(null)
    else view.measureInWindow((_x, y, _w, height) => resolve({ y, height }))
  })

// Ticking a set folds the how-to and opens the rest timer, and between them the next set can end up
// off the screen. `reveal` scrolls just far enough to show it, and not at all when it is in view.
// `topRef` goes on an empty view at the top of the content: measured with the rest it gives every
// position, so nothing depends on a scroll event that has not arrived yet.
/** `above` and `below` are the room kept round it, for what lies over the edges of the list. */
export function useRevealNext(scrollRef: RefObject<ScrollViewInstance | null>, above?: number, below?: number) {
  const nextRef = useRef<ViewRef | null>(null)
  const topRef = useRef<ViewRef | null>(null)
  const reveal = useCallback(() => {
    const scroll = async () => {
      const [frame, top, next] = await Promise.all([inWindow(scrollRef.current?.getNativeScrollRef?.() as ViewRef | null), inWindow(topRef.current), inWindow(nextRef.current)])
      if (!frame || !top || !next) return
      const y = revealOffset({ top: next.y - top.y, bottom: next.y - top.y + next.height, offset: frame.y - top.y, height: frame.height }, above, below)
      if (y !== null) scrollRef.current?.scrollTo({ y, animated: true })
    }
    // Two frames: the tick is committed in the first and laid out by the second.
    requestAnimationFrame(() => requestAnimationFrame(() => { void scroll() }))
  }, [scrollRef, above, below])
  return { nextRef, topRef, reveal }
}
