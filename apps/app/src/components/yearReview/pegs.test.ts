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
})

it('a peg stands just over the tallest stack, on the shelf and never past the page', () => {
  for (const counts of [[10, 4, 0], [60, 1], [1]]) {
    const shapes = pegShapes(counts, 336, 400)
    const top = Math.min(...shapes.filter((s) => 'image' in s).map((s) => s.y))
    for (const s of shapes) if ('fill' in s) expect(s.y).toBeCloseTo(Math.max(0, top - 16))
    // One stands from the shelf behind the plates.
    expect(shapes.filter((s) => 'fill' in s && Math.abs(s.y + s.h - 400) < 0.01).length).toBeGreaterThan(0)
  }
})

it('draws nothing before it knows its room', () => {
  expect(pegShapes([2, 3], 0, 100)).toEqual([])
  expect(pegShapes([2, 3], 100, 0)).toEqual([])
})

it('comes up again out of the top plate of every peg that has one', () => {
  const shapes = pegShapes([3, 0, 2], 336, 400)
  // Drawn after the plates, so over them, ending inside the top one.
  const last = shapes[shapes.length - 1]
  const plate = shapes[shapes.length - 2]
  expect('fill' in last && 'image' in plate && last.y + last.h > plate.y && last.y + last.h < plate.y + plate.h / 2).toBe(true)
})
