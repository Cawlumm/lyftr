import { ROW, WORDS_ROOM, barPlates, barScale, barShapes, sleeveShapes, stackUp, towerLayout } from './liftLayout'

it('lays plates from the middle out, smaller on larger, both sides alike', () => {
  const plates = barPlates([45, 25, 2.5], 'lbs')
  expect(plates.map((p) => p.x)).toEqual([80, 99, 112.75])
  const images = barShapes(plates, 350, 44, 0.5).filter((s) => 'image' in s)
  expect(images).toHaveLength(6)
  const middle = (s: { x: number; w: number }) => s.x + s.w / 2
  expect(middle(images[0]) - 175).toBeCloseTo(40)
  expect(175 - middle(images[1])).toBeCloseTo(40)
})

it('makes every bar smaller together when the widest does not fit', () => {
  const heavy = barPlates(Array(12).fill(45), 'lbs')
  expect(barScale([heavy], 350, ROW.tall)).toBeLessThan(ROW.tall.z)
  expect(barScale([barPlates([45], 'lbs'), []], 350, ROW.tall)).toBe(ROW.tall.z)
})

it('shows a stack as the share of the heaviest used there', () => {
  expect([stackUp(340, 400), stackUp(5, 400), stackUp(400, 400)]).toEqual([8, 1, 9])
})

it('draws a tower plate wider for more moved and never lets one hide', () => {
  const plates = Array.from({ length: 80 }, (_, i) => ({ lbs: i === 0 ? 0 : 1000 * i, colour: 0 }))
  const t = towerLayout(plates, [], 390, 't', false)
  expect(t.plates[0].w).toBe(109)
  expect(t.plates[79].w).toBe(116)
  expect(t.height).toBeLessThanOrEqual(486)
})

// Under a few plates there is nowhere beside them for the picked one's words.
it.each([[1, true], [2, true], [4, true], [40, false]])('keeps room for the words over a tower of %i', (n, short) => {
  const plates = Array.from({ length: n }, () => ({ lbs: 1000, colour: 0 }))
  for (const width of [390, 360]) {
    const t = towerLayout(plates, plates.map((p) => p.lbs), width, 't', false)
    expect(t.short).toBe(short)
    const top = Math.min(...[...t.plates, ...t.before].map((p) => p.y))
    if (short) expect(top).toBeGreaterThanOrEqual(WORDS_ROOM - 10)
    expect(Math.min(...t.plates.map((p) => p.x))).toBeGreaterThanOrEqual(0)
  }
})

it('draws a plate for each set and never wider than the page', () => {
  const images = (groups: number[], width: number) => sleeveShapes(groups, width, 90).filter((s) => 'image' in s)
  expect(images([4, 3, 3], 350)).toHaveLength(10)
  const many = images([8, 8, 8, 8, 8, 8], 320)
  expect(many).toHaveLength(48)
  expect(Math.max(...many.map((s) => s.x + s.w))).toBeLessThanOrEqual(320)
})
