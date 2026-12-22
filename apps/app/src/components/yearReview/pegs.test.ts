import { PEGS_H, pegShapes } from './pegs'

const plates = (counts: number[]) => pegShapes(counts, 336).filter((s) => 'image' in s)

it('stands a plate for every workout, and the tallest peg still fits', () => {
  const counts = [3, 0, 34, 1, 0, 0, 0]
  expect(plates(counts)).toHaveLength(38)
  for (const s of pegShapes(counts, 336)) expect(s.y).toBeGreaterThanOrEqual(0)
  for (const s of plates(counts)) expect(s.y + s.h).toBeLessThanOrEqual(PEGS_H + 0.001)
})

it('draws nothing before it knows its width', () => {
  expect(pegShapes([2, 3], 0)).toEqual([])
})
