import { createContext, useContext } from 'react'

export const BAR = {
  side: 12,
  height: 62,
  /** Text at 200% keeps its labels, so the bar grows. */
  largeHeight: 72,
  plate: 66,
  gap: 8,
} as const

/** The gap under the floating bar, from the screen's bottom edge. */
export const barBottom = (safeBottom: number) => Math.round(safeBottom * 0.35 + 10)

// What the floating bar covers at the bottom of a tab page. The tabs layout says it; a page outside
// the tabs, the wide window's sidebar and a hidden bar all leave it at 0.
export const TabBarInsetContext = createContext(0)

/** Room a scroller leaves under its last row, and a pinned button under itself, so that neither ends
 *  behind the bar. */
export const useTabBarInset = () => useContext(TabBarInsetContext)
