// How many sheets lie over the page. A character under one holds still; one inside a sheet does not.
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'

let open = 0
const heard = new Set<() => void>()
const change = (by: number) => {
  open += by
  heard.forEach((h) => h())
}
const subscribe = (h: () => void) => {
  heard.add(h)
  return () => { heard.delete(h) }
}

/** How deep in sheets this is drawn; 0 on a page. */
export const SheetDepth = createContext(0)

export function useCover(shown: boolean) {
  useEffect(() => {
    if (!shown) return
    change(1)
    return () => change(-1)
  }, [shown])
}

/** Whether anything lies over the page now. */
export const anyCover = () => open > 0

export function useCovered(): boolean {
  const depth = useContext(SheetDepth)
  return useSyncExternalStore(subscribe, () => open > depth, () => false)
}
