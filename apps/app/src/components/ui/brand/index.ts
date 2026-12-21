// The brand pictures, by name: the app mark, the wordmark in both inks and the kettlebell buddy
// (assets/brand, see images.ts). The registry is the list of keys and the file each one is.
export const BRAND_FILES = {
  logoMark: 'logo-mark',
  wordmarkNavy: 'wordmark-navy',
  wordmarkWhite: 'wordmark-white',
  mascotBuddy: 'mascot-buddy',
  mascotBuddyLift: 'mascot-buddy-lift',
} as const

export type BrandKey = keyof typeof BRAND_FILES

export { BRAND_IMAGES } from './images'
export { MASCOT_FIGURE, MASCOT_FIGURE_H, MASCOT_FIGURE_W, MASCOT_LIFT_FIGURE } from './mascotFigure'
