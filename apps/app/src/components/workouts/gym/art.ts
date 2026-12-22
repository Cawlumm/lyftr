// The felt plates of the gym screen. Static requires: a dynamic import() fails on native in Expo Go
// without dev mode. Made by the redesign's plates.py, at 720 px (faces) and 132 x 210 (a set on the bar).
export type PlateColour = 'bright' | 'blue' | 'cream'

/** Face on: `four` grips for a set with two numbers, `two` long ones for a set with one. */
export const FACE = {
  four: {
    bright: require('../../../../assets/gym/p4-bright.webp'),
    blue: require('../../../../assets/gym/p4-blue.webp'),
    cream: require('../../../../assets/gym/p4-cream.webp'),
  },
  two: {
    bright: require('../../../../assets/gym/p2-bright.webp'),
    blue: require('../../../../assets/gym/p2-blue.webp'),
    cream: require('../../../../assets/gym/p2-cream.webp'),
  },
} as const

/** One set on the exercise's bar, a little turned (132 x 210 px, drawn 44 x 70). `pale`, and `night`
 *  in the dark, are a set still to do. */
export const SET = {
  bright: require('../../../../assets/gym/set-bright.webp'),
  blue: require('../../../../assets/gym/set-blue.webp'),
  cream: require('../../../../assets/gym/set-cream.webp'),
  pale: require('../../../../assets/gym/set-pale.webp'),
  night: require('../../../../assets/gym/set-night.webp'),
} as const

/** A ticked set in the list: the plate face on (228 px, drawn 34). */
export const DISC = {
  bright: require('../../../../assets/gym/disc-bright.webp'),
  blue: require('../../../../assets/gym/disc-blue.webp'),
  cream: require('../../../../assets/gym/disc-cream.webp'),
} as const
