import type { ImageSourcePropType } from 'react-native'

// Layers of the loaded bar, all drawn on one 1024x512 canvas from one camera, so stacking them
// is the whole composition. Imported only by BuildingBar: the pictures stay out of the entry bundle.
export const BUILDING_IMAGES = {
  bar: require('../../../assets/building/building-bar.webp'),
  largeLeft: require('../../../assets/building/building-large-left.webp'),
  largeRight: require('../../../assets/building/building-large-right.webp'),
  smallLeft: require('../../../assets/building/building-small-left.webp'),
  smallRight: require('../../../assets/building/building-small-right.webp'),
} satisfies Record<string, ImageSourcePropType>
