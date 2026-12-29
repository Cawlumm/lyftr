import { useWindowDimensions } from 'react-native'

/** A small phone or large text: what stands side by side is put under one another. */
export function useNarrow() {
  const { width, fontScale } = useWindowDimensions()
  return width < 360 || fontScale > 1.15
}
