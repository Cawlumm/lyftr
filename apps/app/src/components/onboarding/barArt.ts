import type { ImageSourcePropType } from 'react-native'

// The three pairs of plates seen face on, for the moment they are in the air. Everything else of
// the bar is drawn, not a picture.
export const PLATE_FACES: readonly [ImageSourcePropType, ImageSourcePropType, ImageSourcePropType] = [
  require('../../../assets/bar/plate-bright.webp'),
  require('../../../assets/bar/plate-dark.webp'),
  require('../../../assets/bar/plate-pale.webp'),
]
