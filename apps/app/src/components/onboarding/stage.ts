import { createContext, useContext, useState, type ComponentRef, type RefObject } from 'react'
import { useWindowDimensions, type View } from 'react-native'
import type { SharedValue } from 'react-native-reanimated'
import type { ObjectKey } from '../ui/objects'
import type { FlightValues } from './useBarMoves'
import type { PartValues } from '../ui/lyftrBar/useLyftrBar'

export type ViewNode = ComponentRef<typeof View>

/** A card's object, as the thing an answer leaves from and comes back to. */
export interface FlightOrigin {
  node: RefObject<ViewNode | null>
  objectKey: ObjectKey
  /** The size its picture is drawn at, px. */
  size: number
  /** How far its block still has to travel into place, px. */
  arriving: SharedValue<number> | null
}

/** What the stage behind the steps offers them. Null where a step is drawn on its own. */
export interface Stage {
  /** Height the header leaves for the bar, px. */
  headerBand: number
  compact: boolean
  /** Height between the header and the button, px, less the space around a step's words. */
  room: number
  origins: Map<string, FlightOrigin>
  parts: readonly PartValues[]
  flights: readonly FlightValues[]
  building: {
    /** Room a step leaves under its words for the full-size bar, px. What stands there is a caption, or the
     *  answers of a build that failed. */
    captionGap: number
    /** There is room for the answers under a failed build's bar. */
    pills: boolean
    /** The step's words are this tall. */
    words: (height: number) => void
    /** The plan is in. */
    ready: () => void
    /** The bar tips over and goes grey while the step says what went wrong. */
    failed: (failed: boolean) => void
  }
  /** The app icon the first workout's card opens from, or null when it did not come from Building. */
  card: () => { top: number; width: number } | null
  /** Top left of the stage in the window, for measuring against it. */
  root: RefObject<ViewNode | null>
}
export const StageContext = createContext<Stage | null>(null)
export const useStage = () => useContext(StageContext)

/** A phone too small for the regular sizes: short, or very narrow. */
export function useCompact(): boolean {
  const { width } = useWindowDimensions()
  return (useContext(StageContext)?.compact ?? false) || width < 340
}

// A one-line title and the line under it, until they have been measured.
export const WORDS_GUESS = 66
/** The room a step has for its content without scrolling; hand `onWords` to the step. */
export function useRoom() {
  const [words, onWords] = useState(WORDS_GUESS)
  const room = useContext(StageContext)?.room
  return { room: room === undefined ? 0 : room - words, onWords }
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}
type Measurable = { getBoundingClientRect?: () => Rect } | null

// Both the browser and React Native's own elements answer this at once, transforms included. Null
// where nothing is laid out (tests), and the caller then shows the change without the flight.
export function rectIn(root: RefObject<ViewNode | null>, node: RefObject<ViewNode | null>): Rect | null {
  const r = (root.current as Measurable)?.getBoundingClientRect?.()
  const n = (node.current as Measurable)?.getBoundingClientRect?.()
  if (!r || !n || !n.width) return null
  return { x: n.x - r.x, y: n.y - r.y, width: n.width, height: n.height }
}
