// The barbell of the app icon, in the icon's own 100 x 100 units (left side; the right mirrors it).
// The icon's two plates a side and the highlight on the bright one are its first three parts, in the
// order they go on. The small plate at the end is onboarding's fourth answer; the icon has none, so it
// is not drawn there.
export interface BarPart {
  x: number
  w: number
  h: number
  r: number
}
export const BAR_PARTS: readonly [BarPart, BarPart, BarPart, BarPart] = [
  { x: 25.7, w: 8.2, h: 42, r: 2.6 },
  { x: 18.5, w: 6, h: 32, r: 2.6 },
  { x: 28.1, w: 2.1, h: 32, r: 1.05 },
  { x: 13.2, w: 4.6, h: 21, r: 2 },
]
export type PartIndex = 0 | 1 | 2 | 3
export const PARTS: readonly PartIndex[] = [0, 1, 2, 3]
/** The part the app icon does not have. */
export const EXTRA_PART: PartIndex = 3
export type Side = -1 | 1

/** Layout px per icon unit. The bar is laid out once at this size and only ever scaled. */
export const UNIT = 4
export const BAR_LENGTH = 68
export const BAR_LEFT = 16
export const BAR_THICKNESS = 5.5

export const COLORS = {
  bright: '#22B8CF',
  dark: '#0E93AD',
  pale: '#EAF7FF',
  navy: '#1B2A4A',
  slate: ['#71809A', '#5C6A82', '#A9B6C8', '#71809A'],
} as const

// Height of the bar's centre line at `t` (0 to 1 along it), relative to the plates' centre: flat at
// bend 0, the icon's smile at 1.
export function sag(t: number, bend: number): number {
  'worklet'
  return bend * (-4 + 44 * t * (1 - t))
}
