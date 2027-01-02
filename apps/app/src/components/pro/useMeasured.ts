// Heights that are known in the first frame somebody sees. A page that slides in with a picture missing,
// because its room is measured only after it was drawn, looks broken for as long as the slide takes.
import { useLayoutEffect, useRef, useState, type ComponentRef } from 'react'
import { useWindowDimensions, type LayoutChangeEvent, type View } from 'react-native'

// From one opening to the next, by what the height depends on.
const last = new Map<string, number>()

/** Tells how tall a view is: before the first paint where the platform can say it, and by onLayout after. */
export function useTall(tell: (height: number) => void) {
  const ref = useRef<ComponentRef<typeof View>>(null)
  useLayoutEffect(() => {
    const view = ref.current as unknown as { getBoundingClientRect?: () => { height: number } } | null
    const now = view?.getBoundingClientRect?.().height
    if (now) tell(now)
    // Once: later changes come by onLayout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { ref, onLayout: (e: LayoutChangeEvent) => tell(e.nativeEvent.layout.height) }
}

/** A height, as it was at the last opening until it is told anew. `guess`: before there was one. */
export function useKeptHeight(what: string, guess: number) {
  const { width, height, fontScale } = useWindowDimensions()
  const key = `${what}|${width}|${height}|${fontScale}`
  const [size, setSize] = useState(() => last.get(key) ?? guess)
  const tell = (now: number) => { last.set(key, now); setSize(now) }
  return [size, tell] as const
}
