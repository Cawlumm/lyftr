import { RACK_COLOURS, RACK_PLATE } from '../dashboard/rackArt'
import type { Shape } from '../progress/liftLayout'

// A year's counts as pegs with a plate for every workout: months, or weekdays. Shapes, so the screen
// and the picture to send draw the same thing.

export const PEGS_H = 130
const PLATE_W = 28
const SQUASH = 0.62

export function pegShapes(counts: number[], width: number): Shape[] {
  if (!(width > 0) || !counts.length) return []
  const column = width / counts.length
  const w = Math.min(PLATE_W, column - 2)
  const h = RACK_PLATE.height * (w / RACK_PLATE.width)
  // One pitch for every peg, so they are true against each other and the tallest still fits.
  const pitch = Math.min(RACK_PLATE.pitch * SQUASH, (PEGS_H - h - 8) / Math.max(1, ...counts))
  return counts.flatMap((n, i) => {
    const middle = column * (i + 0.5)
    const tall = n * pitch + 16
    const image = RACK_PLATE.image[RACK_COLOURS[i % RACK_COLOURS.length]]
    return [
      { fill: 'pole' as const, x: middle - 2.5, y: PEGS_H - tall, w: 5, h: tall, r: 3 },
      ...Array.from({ length: n }, (_, k) => ({ image, x: middle - w / 2, y: PEGS_H - h - k * pitch, w, h })),
    ]
  })
}
