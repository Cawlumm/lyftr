import { LYFTR_BAR, READY_MS } from '../../theme/lyftrMotion'
import { BAR_PARTS, sag, UNIT, type PartIndex, type Side } from '../ui/lyftrBar/shape'
import { bigHome, failedHome, flightMs, HALF_BAR, headerHome, isCompact, objectPose, platePose, seatOf, splitPoint, type BarPose, type StageSize } from './barPath'

const F = LYFTR_BAR.flight
const SCREENS: Record<string, StageSize> = {
  'Dynamic Island': { width: 393, height: 852, top: 59, bottom: 34 },
  notch: { width: 390, height: 844, top: 47, bottom: 34 },
  'camera hole': { width: 360, height: 800, top: 32, bottom: 24 },
  web: { width: 390, height: 844, top: 0, bottom: 0 },
  'smallest phone': { width: 320, height: 568, top: 20, bottom: 0 },
}
const PARTS: PartIndex[] = [0, 1, 2]
const SIDES: Side[] = [-1, 1]
const lands = (side: Side) => (side < 0 ? F.leftLands : 1)
const poseOf = (h: { x: number; y: number; scale: number }): BarPose => ({ x: h.x, y: h.y, scale: h.scale, angle: 0, ride: 0 })

// Half the height a turned plate takes, whichever way up it is drawn.
const reachUp = (part: PartIndex, p: { turn: number; scaleX: number; scaleY: number; face: number }) => {
  const h = (BAR_PARTS[part].h * UNIT * p.scaleY) / 2
  const w = ((p.face ? BAR_PARTS[part].h : BAR_PARTS[part].w) * UNIT * p.scaleX) / 2
  const a = (p.turn * Math.PI) / 180
  return p.face ? Math.hypot(h * Math.cos(a), w * Math.sin(a)) : Math.abs(h * Math.cos(a)) + Math.abs(w * Math.sin(a))
}

describe.each(Object.entries(SCREENS))('on %s', (_name, s) => {
  const home = headerHome(s)
  const bar = poseOf(home)
  // The highest and the lowest card an answer can leave from.
  const cards = [{ x: s.width - 60, y: home.y + 110 }, { x: s.width - 60, y: s.height - s.bottom - 110 }]

  it('the loaded bar clears the safe area, tipped and bouncing', () => {
    const tallest = Math.max(...BAR_PARTS.map((g) => g.h)) * UNIT * home.scale
    const tipped = Math.sin((LYFTR_BAR.land.header.tilt * 1.4 * Math.PI) / 180) * 21 * UNIT * home.scale
    expect(home.y - tallest / 2 - tipped - LYFTR_BAR.unload.lift).toBeGreaterThan(s.top + 1)
    expect(home.y + tallest / 2).toBeLessThanOrEqual(s.top + home.band)
  })

  it('no plate in the air goes under the status area or off the side', () => {
    for (const from of cards) for (const part of PARTS) for (const side of SIDES) {
      for (let p = F.split; p <= lands(side); p += 0.01) {
        const a = platePose(p, part, side, from, home, bar, s.width, false)
        expect(a.y - reachUp(part, a)).toBeGreaterThan(s.top)
        expect(a.x).toBeGreaterThan(10)
        expect(a.x).toBeLessThan(s.width - 10)
      }
    }
  })

  it('the full-size bar and its jump stay below the words above it', () => {
    for (const words of [100, 160, 240]) {
      const wordsEnd = s.top + home.band + words
      const full = bigHome(s, wordsEnd)
      expect(full.y - full.icon / 2).toBeGreaterThanOrEqual(wordsEnd + 11)
      expect(full.icon).toBeLessThanOrEqual(s.width - 56)
      expect(full.jump).toBeGreaterThanOrEqual(LYFTR_BAR.ready.jumpMinPx)
      expect(failedHome(s, wordsEnd).y - HALF_BAR).toBeGreaterThanOrEqual(wordsEnd + 11)
    }
  })
})

describe('one answer', () => {
  const home = headerHome(SCREENS.notch)
  const bar: BarPose = { ...poseOf(home), angle: 0.05, ride: 1 }
  const from = { x: 330, y: 260 }

  it('leaves exactly where the picked card shows its object', () => {
    const a = objectPose(0, from, home, 1)
    expect(a).toMatchObject({ x: from.x, y: from.y, turn: -3 })
    expect(a.scaleY).toBeCloseTo(1.08)
  })

  it('is edge on at the moment it becomes two plates, and in the same place', () => {
    const a = objectPose(F.split, from, home, 1)
    const s = splitPoint(from, home)
    expect(a.scaleX / a.scaleY).toBeCloseTo(0.12)
    for (const side of SIDES) expect(platePose(F.split, 0, side, from, home, bar, 390, false)).toMatchObject({ x: s.x, y: s.y, face: 0 })
    expect([a.x, a.y]).toEqual([expect.closeTo(s.x), expect.closeTo(s.y)])
  })

  it.each(PARTS)('part %i lands on its seat, edge on, at the bar’s own angle and size', (part) => {
    for (const side of SIDES) {
      const a = platePose(lands(side), part, side, from, home, bar, 390, false)
      const seat = seatOf(part, side, bar)
      expect(a.x).toBeCloseTo(seat.x)
      expect(a.y).toBeCloseTo(seat.y)
      expect(a.turn).toBeCloseTo((bar.angle * 180) / Math.PI)
      expect([a.scaleX, a.scaleY, a.face]).toEqual([bar.scale, bar.scale, 0])
    }
  })

  it('takes longer from further away, within limits', () => {
    expect(flightMs({ x: 0, y: 0 }, { x: 0, y: 100 })).toBe(F.ms)
    expect(flightMs({ x: 0, y: 0 }, { x: 0, y: 900 })).toBe(F.maxMs)
  })
})

describe('the bar', () => {
  it('is flat empty and the icon’s own curve when loaded', () => {
    expect([0, 0.5, 1].map((t) => sag(t, 0))).toEqual([expect.closeTo(0), 0, expect.closeTo(0)])
    expect([0, 0.5, 1].map((t) => sag(t, 1))).toEqual([-4, 7, -4])
    expect(LYFTR_BAR.bend.rest[3]).toBe(1)
  })

  it('takes less of a short screen', () => {
    expect(isCompact(SCREENS['smallest phone'])).toBe(true)
    expect(isCompact(SCREENS.notch)).toBe(false)
  })

  it('celebrates for about a second, no longer', () => {
    expect(READY_MS).toBeLessThanOrEqual(1100)
  })
})
