import { useCallback, useEffect, useRef, useState } from 'react'
import { useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance, type ViewInstance } from 'react-native'
import { useMotion } from '../lib/useMotion'

// Keeps the line a sheet is changing above it: the page scrolls up by what the sheet would cover,
// and back when the sheet goes. Spread `scroll` on the ScrollView, add `room` to its bottom
// padding, put `lineRef` on the line and hand `onSheetHeight` to the Sheet's `onHeight`.
export function useLineInSight(open: boolean) {
  const scrollRef = useRef<ScrollViewInstance>(null)
  const lineRef = useRef<ViewInstance>(null)
  const offset = useRef(0)
  const before = useRef<number | null>(null)
  const [lift, setLift] = useState({ room: 0, to: 0 })
  const { height } = useWindowDimensions()
  const { reduced } = useMotion()

  const onSheetHeight = useCallback((sheet: number) => {
    lineRef.current?.measureInWindow((_x, y, _width, line) => {
      const over = y + line + 10 - (height - sheet)
      if (!(over > 0)) return
      before.current ??= offset.current
      setLift({ room: sheet, to: offset.current + over })
    })
  }, [height])

  // After the render that gave the page the room to scroll into.
  useEffect(() => {
    if (lift.room) scrollRef.current?.scrollTo({ y: lift.to, animated: !reduced })
  }, [lift, reduced])

  useEffect(() => {
    if (open || before.current === null) return
    scrollRef.current?.scrollTo({ y: before.current, animated: !reduced })
    before.current = null
    setLift({ room: 0, to: 0 })
  }, [open, reduced])

  return {
    lineRef,
    room: lift.room,
    onSheetHeight,
    scroll: {
      ref: scrollRef,
      scrollEventThrottle: 64,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { offset.current = e.nativeEvent.contentOffset.y },
    },
  }
}
