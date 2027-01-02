import { trail } from './trailPath'
import { hopSet, turned, type HopSet } from './hopFrames'
import { CROUCH, frameAt, HOP_MS, LAND, landing, planWalk, through, timeline, type Walk } from './walk'

const at = (step: number, fill = 0) => ({ step, fill })

describe('what plays', () => {
  it('is nothing with no record: progress from before there was one is not played again', () => {
    expect(planWalk(undefined, at(5, 0.5))).toBeNull()
  })
  it('is the fill alone for a good session that does not finish the step', () => {
    expect(planWalk(at(3, 0.2), at(3, 0.6))).toEqual({ kind: 'fill', fill: 0.2 })
  })
  it('is the walk for a finished step, two at once and a jump by a try', () => {
    expect(planWalk(at(2, 0.9), at(3))).toEqual({ kind: 'walk', from: 2, fill: 0.9 })
    expect(planWalk(at(2), at(4))).toEqual({ kind: 'walk', from: 2, fill: 0 })
    expect(planWalk(at(1), at(5))).toEqual({ kind: 'walk', from: 1, fill: 0 })
  })
  it('walks up from the bottom when the questions have just placed him', () => {
    expect(planWalk(at(0), at(4, 0.1))).toEqual({ kind: 'walk', from: 1, fill: 0 })
    expect(planWalk(at(0), at(1))).toEqual({ kind: 'arrive' })
  })
  it('is nothing downwards, or when nothing has changed', () => {
    expect(planWalk(at(4), at(3, 0.8))).toBeNull()
    expect(planWalk(at(3, 0.5), at(3, 0.5))).toBeNull()
    expect(planWalk(at(3, 0.5), at(3, 0.2))).toBeNull()
    expect(planWalk(at(8), at(8))).toBeNull()
  })
})

describe('when', () => {
  const walk = (from: number): Walk => ({ kind: 'walk', from, fill: 0 })

  it('takes one finished step in about a second and a half', () => {
    const { total, legs } = timeline(walk(2), 3, 7)
    expect(total).toBeGreaterThanOrEqual(1500)
    expect(total).toBeLessThanOrEqual(2000)
    expect(legs).toHaveLength(1)
  })
  it('hops one straight after another, and seven steps are over in about five seconds', () => {
    const { total, legs } = timeline(walk(1), 7, 7)
    expect(total).toBeLessThanOrEqual(5300)
    expect(legs.map((l) => l.hop![1] - l.hop![0])).toEqual(Array(6).fill(HOP_MS))
    expect(legs.slice(1).map((l, i) => l.hop![0] - legs[i].hop![1])).toEqual(Array(5).fill(0))
  })
  it('hops from every step but the last one, whose dots run on to the goal', () => {
    expect(timeline(walk(5), 8, 7).legs.map((l) => !!l.hop)).toEqual([true, true, false])
  })
  it('knows how far through a part it is', () => {
    expect([0, 150, 300].map((t) => through(t, [100, 200]))).toEqual([0, 0.5, 1])
  })
})

it('spaces the dots of the way evenly from one end to the other', () => {
  const dots = trail({ x: 50, y: 300 }, { x: 250, y: 220 })
  expect(dots[0]).toEqual({ x: 50, y: 300 })
  expect(dots.at(-1)).toEqual({ x: 250, y: 220 })
  const gaps = dots.slice(1).map((p, i) => Math.hypot(p.x - dots[i].x, p.y - dots[i].y))
  expect(Math.min(...gaps)).toBeGreaterThan(9)
  expect(Math.max(...gaps)).toBeLessThan(20)
})

it('shows the drawn frames in turn over a hop, each for its share, and none between hops', () => {
  const hops = [[100, 200], [300, 400]] as const
  const starts = [0, 0.2, 0.3, 0.5, 0.82]
  expect([50, 110, 120, 140, 160, 190, 250, 310, 400].map((t) => frameAt(t, hops, starts))).toEqual([-1, 0, 1, 2, 3, 4, -1, 0, -1])
  expect(landing([100, 200])).toBeCloseTo(168)
})

it('turns him over only for a hop against the way he is drawn, and only where the set allows', () => {
  expect([turned({ faces: 'left', mirror: true }, -40), turned({ faces: 'left', mirror: true }, 40), turned({ faces: 'right', mirror: true }, -40), turned({ faces: 'left', mirror: false }, 40)]).toEqual([1, -1, -1, 1])
})

it('keeps the still picture for gear with no drawn set', () => {
  const set: HopSet = { frames: [{ source: 1, from: 0 }], faces: 'left', mirror: false }
  expect(hopSet([], { none: set })).toBe(set)
  expect(hopSet(['belt'], { none: set })).toBeUndefined()
  expect(hopSet(['belt', 'medal'], { belt: set })).toBe(set)
})

it('has drawn frames for him with nothing on, in order, moving him only from the fourth to the seventh', () => {
  const froms = hopSet([])!.frames.map((f) => f.from)
  expect(froms[0]).toBe(0)
  expect([...froms].sort((a, b) => a - b)).toEqual(froms)
  expect(froms.filter((f) => f >= CROUCH && f < LAND)).toHaveLength(3)
})
