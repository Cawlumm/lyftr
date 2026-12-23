import type { PlateArt } from '@lyftr/shared'
import { STEEL } from '../ui/objects/hues'

// The pictures Progress is drawn with and their sizes in points (the board's plates.json; files are
// 3x). scripts/sync-rack-art.mjs copies them in. Static requires: a dynamic import() fails on native
// in Expo Go without dev mode.

/** A plate on a loaded bar: how thick it is, how high, and how wide its picture is. */
export const LOAD: Record<PlateArt, { t: number; d: number; w: number; image: number }> = {
  45: { t: 20, d: 156, w: 78, image: require('../../../assets/lift/load-45.webp') },
  35: { t: 18, d: 138, w: 70, image: require('../../../assets/lift/load-35.webp') },
  25: { t: 16, d: 118, w: 60, image: require('../../../assets/lift/load-25.webp') },
  10: { t: 13, d: 88, w: 48, image: require('../../../assets/lift/load-10.webp') },
  5: { t: 11, d: 66, w: 38, image: require('../../../assets/lift/load-5.webp') },
  2.5: { t: 9.5, d: 50, w: 32, image: require('../../../assets/lift/load-2.5.webp') },
  1.25: { t: 8, d: 40, w: 26, image: require('../../../assets/lift/load-1.25.webp') },
}

export const ART = {
  setBright: require('../../../assets/lift/set-bright.webp'),
  setDark: require('../../../assets/lift/set-dark.webp'),
  post: require('../../../assets/lift/post.webp'),
  disc: require('../../../assets/lift/disc-bright.webp'),
  discBest: require('../../../assets/lift/disc-cream.webp'),
} as const

/**
 * The pictures of a lift that is not a barbell or dumbbells, and where each lies in the box of
 * train/LiftThing (136 x 62 points): x, y, width, height. 7.5 pixels a point.
 */
export const PICTURES = {
  bag: { image: require('../../../assets/lift/bag.webp') as number, at: [27.6, 1.2, 80.8, 57.2] },
  ball: { image: require('../../../assets/lift/ball.webp') as number, at: [40.4, 4.8, 55.2, 56.4] },
  'ball-big': { image: require('../../../assets/lift/ball-big.webp') as number, at: [38.8, 3.2, 58.4, 58.4] },
  band: { image: require('../../../assets/lift/band.webp') as number, at: [1.2, 2, 133.6, 42.8] },
  box: { image: require('../../../assets/lift/box.webp') as number, at: [39.2, 10.4, 57.6, 51.2] },
  'cable-bar': { image: require('../../../assets/lift/cable-bar.webp') as number, at: [52.8, 6.4, 82, 30] },
  'cable-frame': { image: require('../../../assets/lift/cable-frame.webp') as number, at: [0.4, 1.2, 100.4, 60.8] },
  'cable-grip': { image: require('../../../assets/lift/cable-grip.webp') as number, at: [73.6, 6.4, 40.8, 41.2] },
  'cable-seat': { image: require('../../../assets/lift/cable-seat.webp') as number, at: [78.4, 40.4, 30.8, 21.6] },
  'doll-crunch': { image: require('../../../assets/lift/doll-crunch.webp') as number, at: [20.4, 9.2, 104, 51.6] },
  'doll-dip': { image: require('../../../assets/lift/doll-dip.webp') as number, at: [21.6, 2, 92.8, 59.6] },
  'doll-hang': { image: require('../../../assets/lift/doll-hang.webp') as number, at: [48, 0, 52, 56.4] },
  'doll-leg-raise': { image: require('../../../assets/lift/doll-leg-raise.webp') as number, at: [29.6, 0.4, 72, 60] },
  'doll-plank': { image: require('../../../assets/lift/doll-plank.webp') as number, at: [0.8, 16, 126, 44.4] },
  'doll-pull-up': { image: require('../../../assets/lift/doll-pull-up.webp') as number, at: [40.8, 1.2, 54.4, 58.8] },
  'doll-push-up': { image: require('../../../assets/lift/doll-push-up.webp') as number, at: [15.6, 2, 98.4, 58.4] },
  'doll-squat': { image: require('../../../assets/lift/doll-squat.webp') as number, at: [45.6, 3.2, 49.2, 57.2] },
  'doll-stretch': { image: require('../../../assets/lift/doll-stretch.webp') as number, at: [30, 4, 74.4, 56.4] },
  kettlebell: { image: require('../../../assets/lift/kettlebell.webp') as number, at: [46.4, 2, 43.2, 58.8] },
  'legs-frame': { image: require('../../../assets/lift/legs-frame.webp') as number, at: [0.4, 1.6, 134.8, 60.4] },
  'legs-plate': { image: require('../../../assets/lift/legs-plate.webp') as number, at: [43.6, 11.6, 32.4, 38.4] },
  mat: { image: require('../../../assets/lift/mat.webp') as number, at: [8, 4.8, 117.6, 53.6] },
  'press-arm': { image: require('../../../assets/lift/press-arm.webp') as number, at: [45.6, 5.2, 36.8, 33.6] },
  'press-frame': { image: require('../../../assets/lift/press-frame.webp') as number, at: [0.4, 1.6, 135.2, 60.4] },
  rings: { image: require('../../../assets/lift/rings.webp') as number, at: [28, 2.8, 80, 58] },
  roller: { image: require('../../../assets/lift/roller.webp') as number, at: [22.8, 16.4, 90.4, 44] },
  'stack-rest': { image: require('../../../assets/lift/stack-rest.webp') as number, at: [8.8, 46.8, 33.6, 9.2] },
  'stack-up': { image: require('../../../assets/lift/stack-up.webp') as number, at: [8.8, 46.8, 33.6, 9.2] },
  // The app's own: the shoe of the object pictures, and a disc.
  shoe: { image: require('../../../assets/objects/shoe.webp') as number, at: [37, 0, 62, 62] },
  plate: { image: ART.disc as number, at: [40, 3, 56, 56] },
} as const

const setBlue = require('../../../assets/gym/set-blue.webp') as number
const setViolet = require('../../../assets/lift/set-violet.webp') as number

/** The plates of a workout's bar, in the order its exercises take them. */
export const SLEEVE_PLATES: readonly number[] = [ART.setBright, ART.setDark, setBlue, setViolet, ART.setDark, ART.setBright]

/** A plate seen from the front: a day of a round, or of a month. In the order of dayColours. */
export const DISCS: readonly number[] = [
  ART.disc,
  require('../../../assets/lift/disc-blue.webp'),
  require('../../../assets/lift/disc-dark.webp'),
  require('../../../assets/lift/disc-violet.webp'),
]

/** A plate of the tower, in the order of TowerPlate.colour. */
export const WIDE: readonly number[] = [
  require('../../../assets/lift/wide-bright.webp'),
  require('../../../assets/lift/wide-blue.webp'),
  require('../../../assets/lift/wide-dark.webp'),
  require('../../../assets/lift/wide-violet.webp'),
]
export const WIDE_BEFORE = {
  light: require('../../../assets/lift/wide-pale.webp') as number,
  dark: require('../../../assets/lift/wide-dark.webp') as number,
}

/** The bar, lit from above, in each theme: navy steel on a light page, steel blue on a dark one. */
export const BAR = { light: ['#3A4E7C', '#1B2A4A'], dark: [STEEL.dark.body, STEEL.dark.shade] } as const
export const SHELF_INK = '#3D58A6'
