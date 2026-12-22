import type { NumberWindow } from '../ui/NumberLine'

// The felt bathroom scale, whole for the page and only its window end for a sheet. Sizes are what
// is shown; the pictures are three times that.
export const SCALE_TALL: NumberWindow = {
  source: require('../../../assets/scale/scale.webp'),
  width: 226, height: 215, box: { left: 37, top: 17, width: 152, height: 58 }, nudge: { top: 22, width: 58, height: 58 },
}

export const SCALE_SHORT: NumberWindow = {
  source: require('../../../assets/scale/scale.webp'),
  width: 170, height: 162, box: { left: 28, top: 12, width: 114, height: 45 }, nudge: { top: 6, width: 58, height: 58 },
}

export const SCALE_LOW: NumberWindow = {
  source: require('../../../assets/scale/scale-low.webp'),
  width: 188, height: 69, box: { left: 12, top: 9, width: 164, height: 51 }, nudge: { top: 11, width: 72, height: 46 },
}
