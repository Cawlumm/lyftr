import { RACK_COLOURS, RACK_PLATE } from '../dashboard/rackArt'
import type { Shape } from '../progress/liftLayout'

// A year's counts as tall pegs with a plate for every workout: months, or weekdays. Shapes, so the
// screen and the picture to send draw the same thing.

const MOST_WIDE = 50
// How much thicker than on Home a plate may be drawn to fill a tall page.
const MOST_STRETCH = 1.8
// How far a peg stands out over the tallest stack.
const TIP = 16

export function pegShapes(counts: number[], width: number, height: number): Shape[] {
  if (!(width > 0) || !(height > 0) || !counts.length) return []
  const column = width / counts.length
  const w = Math.min(MOST_WIDE, column - 2)
  const flat = w / RACK_PLATE.width
  const peak = Math.max(1, ...counts)
  // One size for every peg, so they are true against each other and the tallest still fits.
  const stretch = Math.min(MOST_STRETCH, (height - 8) / (flat * (RACK_PLATE.height + (peak - 1) * RACK_PLATE.pitch)))
  const h = RACK_PLATE.height * flat * stretch
  const pitch = RACK_PLATE.pitch * flat * stretch
  const pole = Math.min(height, h + (peak - 1) * pitch + TIP)
  return counts.flatMap((n, i) => {
    const middle = column * (i + 0.5)
    const image = RACK_PLATE.image[RACK_COLOURS[i % RACK_COLOURS.length]]
    return [
      { fill: 'pole' as const, x: middle - 3, y: height - pole, w: 6, h: pole, r: 3 },
      ...Array.from({ length: n }, (_, k) => ({ image, x: middle - w / 2, y: height - h - k * pitch, w, h })),
      // Up again out of the top plate's hole.
      ...(n ? [{ fill: 'pole' as const, x: middle - 3, y: height - pole, w: 6, h: pole - h - (n - 1) * pitch + (h * RACK_PLATE.hole) / RACK_PLATE.height + 1.4, r: 3 }] : []),
    ]
  })
}
