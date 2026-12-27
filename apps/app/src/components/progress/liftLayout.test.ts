import { isFigure, type LiftPicture } from '@lyftr/shared'
import { PICTURES } from './liftArt'
import {
  BOX, ROW, WORDS_ROOM, barPlates, barScale, barShapes, pictureShapes, slabsUp, sleeveShapes, stillShapes, towerLayout, type Pictured,
} from './liftLayout'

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
  expect([slabsUp(340, 400), slabsUp(5, 400), slabsUp(400, 400), slabsUp(100, 0), slabsUp(0, 400)]).toEqual([5, 1, 6, 6, 0])
})

const ALL: Pictured[] = [
  'cable-bar', 'cable-grip', 'press', 'legs', 'kettlebell', 'band', 'ball', 'ball-big', 'box', 'plate', 'rings', 'roller', 'mat', 'bag', 'shoe',
  'doll-pull-up', 'doll-hang', 'doll-dip', 'doll-push-up', 'doll-plank', 'doll-crunch', 'doll-leg-raise', 'doll-squat', 'doll-stretch',
]
const images = (picture: Pictured, weight = 0, heaviest = 0) =>
  pictureShapes(picture, { weight, heaviest }).flatMap((s) => ('image' in s ? [s] : []))
const up = (weight: number, heaviest: number) => images('press', weight, heaviest).filter((s) => s.image === PICTURES['stack-up'].image).length

it.each(ALL)('keeps %s inside its box, with and without a weight', (picture) => {
  for (const weight of [0, 18, 400]) {
    for (const s of pictureShapes(picture, { weight, heaviest: 200 })) {
      expect(s.x).toBeGreaterThanOrEqual(0)
      expect(s.x + s.w).toBeLessThanOrEqual(BOX.w + 3)
      expect(s.y).toBeGreaterThanOrEqual(0)
      expect(s.y + s.h).toBeLessThanOrEqual(BOX.h + 0.1)
    }
  }
})

it('lifts none, some or all of a stack, and none with no weight known', () => {
  expect([up(0, 200), up(100, 200), up(200, 200), up(100, 0), up(0, 0)]).toEqual([0, 3, 6, 6, 0])
  const at = (weight: number) => images('cable-bar', weight, 200)
  // The handle and its cable rise with what is lifted; the frame stands still.
  expect(at(0)[0].y - at(100)[0].y).toBeCloseTo(5.4)
  expect(at(0)[1]).toEqual(at(100)[1])
  expect(images('press', 0)[1].x - images('press', 50, 50)[1].x).toBe(3)
})

it('grows a kettlebell with its weight, standing on one line', () => {
  const bell = (lbs: number) => images('kettlebell', lbs)[0]
  expect(bell(18).h).toBeLessThan(bell(53).h)
  expect(bell(400).h).toBe(60)
  for (const lbs of [0, 18, 53, 400]) expect(bell(lbs).y + bell(lbs).h).toBeCloseTo(61)
})

it('hangs a figure from the bar across the room, hands over it', () => {
  for (const picture of ['doll-pull-up', 'doll-hang', 'rings'] as const) {
    const [bar, figure] = pictureShapes(picture, {}, 300)
    expect(bar).toMatchObject({ fill: 'bar', x: 0, w: 300 })
    expect(figure.y).toBeLessThan(bar.y)
    expect(figure.y + figure.h).toBeGreaterThan(bar.y + bar.h)
    // A raised leg reaches a little to one side.
    expect(Math.abs(figure.x + figure.w / 2 - 150)).toBeLessThanOrEqual(6)
  }
})

it.each(ALL.filter((p): p is Pictured => isFigure(p as LiftPicture) || p === 'press'))('draws %s on a rack row, tall or short, inside its height', (picture) => {
  for (const size of [ROW.tall, ROW.short]) {
    for (const s of stillShapes({ picture, lbs: 100, heaviest: 100 }, 296, size)) {
      expect(s.y).toBeGreaterThanOrEqual(0)
      expect(s.y + s.h).toBeLessThanOrEqual(size.box)
    }
  }
})

it('leaves the rod alone where nothing was done', () => {
  expect(stillShapes({ picture: 'doll-dip', lbs: 0, rod: true }, 300, ROW.tall)).toEqual([expect.objectContaining({ fill: 'bar', x: 0, w: 300 })])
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
