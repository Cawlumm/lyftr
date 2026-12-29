// The felt plates of the gym screen. Static requires: a dynamic import() fails on native in Expo Go
// without dev mode. One Blender model turned: 1080 px (faces) and 3x of the biggest use for the rest.
// Cream is a new best and nothing else; a warm-up is pale.
export type PlateColour = 'bright' | 'blue' | 'cream' | 'pale'

/** Face on: `four` grips for a set with two numbers, `two` long ones for a set with one. */
export const FACE = {
  four: {
    bright: require('../../../../assets/gym/p4-bright.webp'),
    blue: require('../../../../assets/gym/p4-blue.webp'),
    cream: require('../../../../assets/gym/p4-cream.webp'),
    pale: require('../../../../assets/gym/p4-pale.webp'),
  },
  two: {
    bright: require('../../../../assets/gym/p2-bright.webp'),
    blue: require('../../../../assets/gym/p2-blue.webp'),
    cream: require('../../../../assets/gym/p2-cream.webp'),
    pale: require('../../../../assets/gym/p2-pale.webp'),
  },
} as const

/** One set on the exercise's bar, a little turned (132 x 210 px, drawn 44 x 70). */
export const SET = {
  bright: require('../../../../assets/gym/set-bright.webp'),
  blue: require('../../../../assets/gym/set-blue.webp'),
  cream: require('../../../../assets/gym/set-cream.webp'),
  pale: require('../../../../assets/gym/set-pale.webp'),
} as const

/** A ticked set in the list: the plate face on (228 px, drawn 34). */
export const DISC = {
  bright: require('../../../../assets/gym/disc-bright.webp'),
  blue: require('../../../../assets/gym/disc-blue.webp'),
  cream: require('../../../../assets/gym/disc-cream.webp'),
  pale: require('../../../../assets/gym/disc-pale.webp'),
} as const

/** What is laid over and under a face: the signs in its grips, and its shadow on the page. */
export const SIGN = { minus: require('../../../../assets/gym/minus.webp'), plus: require('../../../../assets/gym/plus.webp') } as const
export const SHADOW = require('../../../../assets/gym/shadow.webp')

/** Everything the big plate is drawn of, fetched before it is looked for. */
export const PLATE_PAGE = [...Object.values(FACE.four), ...Object.values(FACE.two), SIGN.minus, SIGN.plus, SHADOW]
