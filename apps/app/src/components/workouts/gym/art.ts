// The felt plates of the gym screen. Static requires: a dynamic import() fails on native in Expo Go
// without dev mode. Made by the redesign's plates.py, at 720 px (faces) and 66 x 198 (edge on).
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

/** Edge on, standing on the exercise's bar. */
export const EDGE = {
  bright: require('../../../../assets/gym/e-bright.webp'),
  blue: require('../../../../assets/gym/e-blue.webp'),
  cream: require('../../../../assets/gym/e-cream.webp'),
} as const
