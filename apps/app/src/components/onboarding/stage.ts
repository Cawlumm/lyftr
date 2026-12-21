import { createContext, useContext, type ComponentRef, type RefObject } from 'react'
import type { View } from 'react-native'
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
  origins: Map<string, FlightOrigin>
  parts: readonly PartValues[]
  flights: readonly FlightValues[]
  building: {
    /** Room a step leaves under its words for the full-size bar, px. */
    captionGap: number
    /** The step's words are this tall. */
    words: (height: number) => void
    /** The plan is in. */
    ready: () => void
    /** The bar waits in the header while the step says what went wrong. */
    failed: (failed: boolean) => void
  }
  /** The app icon the first workout's card opens from, or null when it did not come from Building. */
  card: () => { top: number; width: number } | null
  /** Top left of the stage in the window, for measuring against it. */
  root: RefObject<ViewNode | null>
}
export const StageContext = createContext<Stage | null>(null)
export const useStage = () => useContext(StageContext)

/** How the step a component belongs to is coming or going. Null: it is simply there. */
export interface Layer {
  leaving: boolean
  /** 1 forward, -1 back. */
  dir: 1 | -1
  /** Nothing was answered: hardly any movement. */
  quiet: boolean
  /** It arrives with a move; false for the step the flow opened on. */
  arrives: boolean
  /** ms before its first block sets off. */
  delay: number
  /** The step on the other side has a button too, so the header and footer just change. */
  keepsChrome: boolean
}
export const LayerContext = createContext<Layer | null>(null)
export const useLayer = () => useContext(LayerContext)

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
