import { pegShapes } from './pegs'

const plates = (counts: number[], height = 300) => pegShapes(counts, 336, height).filter((s) => 'image' in s)

it('stands a plate for every workout, and the tallest peg fits the height given', () => {
  const counts = [3, 0, 34, 1, 0, 0, 0]
  expect(plates(counts)).toHaveLength(38)
  for (const height of [120, 300]) {
    for (const s of plates(counts, height)) {
      expect(s.y).toBeGreaterThanOrEqual(0)
      expect(s.y + s.h).toBeLessThanOrEqual(height + 0.001)
    }
  }
})

it('a taller page draws taller pegs', () => {
  const top = (height: number) => height - Math.min(...plates([10, 4], height).map((s) => s.y))
  expect(top(400)).toBeGreaterThan(top(150))
  for (const s of pegShapes([10, 4], 336, 400)) if ('fill' in s) expect(s.h).toBe(400)
})

it('draws nothing before it knows its room', () => {
  expect(pegShapes([2, 3], 0, 100)).toEqual([])
  expect(pegShapes([2, 3], 100, 0)).toEqual([])
})
