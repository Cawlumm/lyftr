/** [ms, value] keys. */
export type Keys = readonly (readonly number[])[]

export interface EntranceData {
  /** Where he stands in the still picture, shares of its side. */
  ground: readonly number[]
  /** From here no picture of the run sheet is shown again. */
  dropRunMs: number
  /** width, height, and the px to a side of the still, per sheet: run, hello. */
  sheets: readonly (readonly number[])[]
  /** The most pieces of each sheet one picture takes. */
  slots: readonly number[]
  /**
   * sheet, x, y, w, h in the sheet; then the window's left and top in the still, in the sheet's px to
   * a side, and that number where the piece has its own.
   */
  pieces: readonly (readonly number[])[]
  /** From which ms, and the pieces in drawing order. The last has none: the still. */
  frames: readonly (readonly [number, readonly number[]])[]
  path: Record<'x' | 'up' | 'size' | 'turn' | 'squash', Keys>
  /** ms, x of the middle from the ground, width, strength. */
  shadow: Keys
  foot: { piece: number; fade: Keys }
  /** ms, x of the near foot, x of the far one, height above the final ground. */
  skid: Keys
}
