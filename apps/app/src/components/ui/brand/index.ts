// The brand pictures, by name: the app mark, the wordmark in both inks and the kettlebell buddy,
// waving (`mascotBuddy`) and in his other poses, one for each place he stands in (assets/brand, see images.ts). The registry is the list of keys and the file each one is.
export const BRAND_FILES = {
  logoMark: 'logo-mark',
  wordmarkNavy: 'wordmark-navy',
  wordmarkWhite: 'wordmark-white',
  mascotBuddy: 'mascot-buddy',
  mascotKey: 'mascot-key',
  mascotPlate: 'mascot-plate',
  mascotBoard: 'mascot-board',
  mascotLens: 'mascot-lens',
  mascotPlug: 'mascot-plug',
  mascotScale: 'mascot-scale',
  mascotWalk1: 'mascot-walk1',
  mascotWalk2: 'mascot-walk2',
  mascotWalk3: 'mascot-walk3',
  mascotParty: 'mascot-party',
  mascotLookup: 'mascot-lookup',
  mascotPacket: 'mascot-packet',
  mascotBowl: 'mascot-bowl',
  mascotRest: 'mascot-rest',
  mascotFlex: 'mascot-flex',
  mascotJump: 'mascot-jump',
  mascotWin: 'mascot-win',
} as const

export type BrandKey = keyof typeof BRAND_FILES

export { BRAND_IMAGES } from './images'
export { MASCOT_FIGURE, MASCOT_FIGURE_H, MASCOT_FIGURE_W, type MascotPose } from './mascotFigure'
