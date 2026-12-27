import type { ImageSourcePropType } from 'react-native'

// The buddy's lift, rendered from his model: the frames in assets/brand/lift, in order. The first
// 18 are the lift, ending on the hold; the rest are one pump, which ends on the hold again.
export const LIFT_FRAMES: readonly ImageSourcePropType[] = [
  require('../../../../assets/brand/lift/00.webp'),
  require('../../../../assets/brand/lift/01.webp'),
  require('../../../../assets/brand/lift/02.webp'),
  require('../../../../assets/brand/lift/03.webp'),
  require('../../../../assets/brand/lift/04.webp'),
  require('../../../../assets/brand/lift/05.webp'),
  require('../../../../assets/brand/lift/06.webp'),
  require('../../../../assets/brand/lift/07.webp'),
  require('../../../../assets/brand/lift/08.webp'),
  require('../../../../assets/brand/lift/09.webp'),
  require('../../../../assets/brand/lift/10.webp'),
  require('../../../../assets/brand/lift/11.webp'),
  require('../../../../assets/brand/lift/12.webp'),
  require('../../../../assets/brand/lift/13.webp'),
  require('../../../../assets/brand/lift/14.webp'),
  require('../../../../assets/brand/lift/15.webp'),
  require('../../../../assets/brand/lift/16.webp'),
  require('../../../../assets/brand/lift/17.webp'),
  require('../../../../assets/brand/lift/18.webp'),
  require('../../../../assets/brand/lift/19.webp'),
  require('../../../../assets/brand/lift/20.webp'),
  require('../../../../assets/brand/lift/21.webp'),
  require('../../../../assets/brand/lift/22.webp'),
  require('../../../../assets/brand/lift/23.webp'),
]
export const HOLD = 17
/** When each frame of the lift appears, ms. */
export const LIFT = [0, 140, 220, 300, 380, 430, 480, 530, 575, 615, 655, 700, 770, 820, 880, 960, 1060, 1200] as const
/** The same for the pump, from its tap; the last one is back at the hold. */
export const PUMP = [70, 140, 210, 280, 350, 440, 540] as const
/** Shares of the picture's side: the bounds of every frame together, and the ground he stands on. */
export const LIFT_BOX = { left: 0.031, right: 0.969, top: 0.039, feet: 0.907, lockoutMs: 770 } as const
/** The bar in the first frame, where he has just taken hold of it: the plates' centre, and how long it is. */
export const LIFT_BAR = { x: 0.5, y: 0.725, width: 0.93, bend: 0.55 } as const
/** And at the top of the lift. */
export const LIFT_TOP = { x: 0.5, y: 0.22 } as const
