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
  bead: require('../../../assets/lift/bead-bright.webp'),
  beadNew: require('../../../assets/lift/bead-cream.webp'),
  slab: require('../../../assets/lift/slab-bright.webp'),
  slabPale: require('../../../assets/lift/slab-pale.webp'),
  slabNight: require('../../../assets/lift/slab-night.webp'),
  pin: require('../../../assets/lift/pin.webp'),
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
