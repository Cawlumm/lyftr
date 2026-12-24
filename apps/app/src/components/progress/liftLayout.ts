import { plateArt, type LiftPicture } from '@lyftr/shared'
import { ART, LOAD, PICTURES, SLEEVE_PLATES, WIDE, WIDE_BEFORE } from './liftArt'

// Where everything on the rack and the tower stands, in points of the board. The screen draws these
// shapes with views and the shared pictures draw the same ones as SVG, so the two cannot differ.

export type Shape =
  | { image: number; x: number; y: number; w: number; h: number; flip?: boolean }
  | { fill: 'bar' | 'shelf' | 'pole'; x: number; y: number; w: number; h: number; r?: number }

/** A rack row's picture: its height and where the bar runs in it. */
export const ROW = { tall: { box: 88, line: 44, z: 0.54 }, short: { box: 76, line: 38, z: 0.46 } } as const
export interface RowSize { box: number; line: number; z: number }

export interface BarPlate {
  /** Which plate of a side it is, and which picture: the same key is the same plate on another look. */
  key: string
  image: number
  /** From the middle of the bar to the plate's middle, then its picture's size. */
  x: number
  d: number
  w: number
  t: number
  /** How far out it is, for the order plates slide in. */
  index: number
}

const COLLAR = 70
const BARE_TIP = 66

export function barPlates(side: number[], unit: 'lbs' | 'kg'): BarPlate[] {
  let x = COLLAR
  return side.map((size, index) => {
    const art = plateArt(size, unit)
    const p = LOAD[art]
    const plate = { key: `${index}:${art}`, image: p.image, x: x + p.t / 2, d: p.d, w: p.w, t: p.t, index }
    x += p.t + 1
    return plate
  })
}

// Half a plate's hole, as a share of its picture's width. A bar that comes out of a plate starts this
// far back from the hole's middle, or the dark of the hole shows beside it.
const HOLE = 0.045

/** Where the bar's end begins: in the hole on the face of the last plate. */
export const barTip = (plates: BarPlate[]) => {
  const last = plates[plates.length - 1]
  return last ? last.x + last.t * 0.47 - last.w * HOLE : BARE_TIP
}

/** One size for every bar of a rack, so they are true against each other and the widest still fits. */
export function barScale(loads: BarPlate[][], width: number, size: RowSize): number {
  const need = Math.max(0, ...loads.map((plates) => (plates.length ? barTip(plates) + 6 : 0)))
  return need && width ? Math.min(size.z, (width / 2 - 4) / need) : size.z
}

export const BAR_H = 7

export function barShapes(plates: BarPlate[], width: number, line: number, z: number): Shape[] {
  const half = width / 2
  const rod = { fill: 'bar' as const, y: line - BAR_H / 2, h: BAR_H, r: 3 }
  const tip = barTip(plates) * z
  return [
    { ...rod, x: 0, w: width },
    ...plates.flatMap((p) => [1, -1].map((s) => ({
      image: p.image, flip: s < 0, x: half + s * p.x * z - (p.w * z) / 2, y: line + (-p.d / 2 - 2) * z, w: p.w * z, h: (p.d + 4) * z,
    }))),
    { ...rod, x: half + tip, w: Math.max(0, half - tip) },
    { ...rod, x: 0, w: Math.max(0, half - tip) },
  ]
}

// Laid out at the size it is seen at. A transform would blow up a picture already decoded small.
export const sized = (shapes: Shape[], k: number, dx = 0, dy = 0): Shape[] =>
  shapes.map((s) => ({ ...s, x: s.x * k + dx, y: s.y * k + dy, w: s.w * k, h: s.h * k, ...('r' in s && s.r ? { r: s.r * k } : null) }))

/* ---- every other lift, in points of one box: the THING of train/LiftThing ---- */

export const BOX = { w: 136, h: 62 } as const
/** A rack row's pictures are this many times the box's size. */
export const RACK_SCALE = 1.32

// A stack is six slabs from the floor up. What is lifted rises by `rise`; with nothing lifted the
// lat bar and handle stand that much lower, and the press arm and foot plate `give` to the right.
const STACK = { slabs: 6, pitch: 7.19, rise: 5.4, give: 3 } as const

/** Slabs that are lifted: the weight against the heaviest ever used there; none with no weight known. */
export const slabsUp = (weight: number, heaviest: number) =>
  weight > 0 ? Math.max(1, Math.min(STACK.slabs, Math.round((weight / Math.max(weight, heaviest)) * STACK.slabs))) : 0

/** A kettlebell's height in the box: it grows with its weight. */
const bellHeight = (lbs: number) => Math.min(60, 22 + 4.1 * Math.sqrt(Math.max(10, lbs)))

// Where the app's own bar runs (its middle) for what hangs from it, and the floor for what is done on it.
const BAR_AT: Partial<Record<LiftPicture, number>> = { 'doll-pull-up': 15.2, 'doll-hang': 4.9, rings: 6.4 }
const BAR_THICK = 6
const FLOOR = 59.4
const ON_FLOOR: readonly LiftPicture[] = ['doll-push-up', 'doll-plank', 'doll-crunch', 'doll-leg-raise', 'doll-squat', 'doll-stretch']

const pic = (name: keyof typeof PICTURES, dx = 0, dy = 0) => {
  const [x, y, w, h] = PICTURES[name].at
  return { image: PICTURES[name].image, x: x + dx, y: y + dy, w, h }
}

export interface Load { weight?: number; heaviest?: number }
export type Pictured = Exclude<LiftPicture, 'bar' | 'dumbbells'>

/** What is drawn, back to front, in a room `width` points of the box wide. */
export function pictureShapes(picture: Pictured, { weight = 0, heaviest = 0 }: Load = {}, width: number = BOX.w): Shape[] {
  const dx = (width - BOX.w) / 2
  if (picture === 'cable-bar' || picture === 'cable-grip' || picture === 'press' || picture === 'legs') {
    const up = slabsUp(weight, heaviest)
    const slabs = Array.from({ length: STACK.slabs }, (_, i) => {
      const lifted = i >= STACK.slabs - up
      return pic(lifted ? 'stack-up' : 'stack-rest', dx, -i * STACK.pitch - (lifted ? STACK.rise : 0))
    })
    const give = up ? 0 : STACK.give
    if (picture === 'press') return [pic('press-frame', dx), pic('press-arm', dx + give), ...slabs]
    if (picture === 'legs') return [pic('legs-frame', dx), pic('legs-plate', dx + give), ...slabs]
    // The cable runs up behind the beam, so the handle is drawn first.
    return [
      pic(picture, dx, up ? 0 : STACK.rise), pic('cable-frame', dx),
      ...(picture === 'cable-bar' ? [pic('cable-seat', dx)] : []), ...slabs,
    ]
  }
  if (picture === 'kettlebell') {
    const s = pic(picture)
    const k = bellHeight(weight) / s.h
    return [{ image: s.image, x: dx + BOX.w / 2 + (s.x - BOX.w / 2) * k, y: BOX.h - 1 - s.h * k, w: s.w * k, h: s.h * k }]
  }
  const bar = BAR_AT[picture]
  const floor = Math.min(124, width - 12)
  return [
    ...(bar !== undefined ? [{ fill: 'bar' as const, x: 0, y: bar - BAR_THICK / 2, w: width, h: BAR_THICK, r: 3 }] : []),
    ...(ON_FLOOR.includes(picture) ? [{ fill: 'shelf' as const, x: (width - floor) / 2, y: FLOOR, w: floor, h: 2.6, r: 1.3 }] : []),
    pic(picture, dx),
  ]
}

export interface Still {
  picture: Exclude<LiftPicture, 'bar'>
  /** Pounds: what a dumbbell and a kettlebell grow with, and what a stack lifts. */
  lbs: number
  /** What a stack is measured against. */
  heaviest?: number
  /** One dumbbell and no shelf: a lift in a line of a list. */
  one?: boolean
  /** Nothing was done then: the rod alone. */
  rod?: boolean
}

const MOST_HEAD = 78

function dumbbells({ lbs, one }: Still, width: number, size: RowSize): Shape[] {
  const k = size.z / ROW.tall.z
  // Capped: past this a heavy pair is taller than the box it stands in.
  const d = Math.min(MOST_HEAD, 26 + Math.sqrt(Math.max(0, lbs)) * 4.1) * k
  const z = d / 66
  const W = 44 * z
  const half = 21 * k + W * 0.62
  const line = size.line
  const pair: Shape[] = (one ? [0] : [-72, 72]).flatMap((off) => {
    const cx = width / 2 + off * k
    return [
      { fill: 'bar' as const, x: cx - half, y: line - 4, w: half * 2, h: 8, r: 3 },
      ...[-1, 1].flatMap((s) => [ART.setBright, ART.setDark].map((image, q) => ({
        image, flip: s < 0, x: cx + s * (24 * k + q * 11 * z) - W / 2, y: line - 35 * z, w: W, h: 70 * z,
      }))),
      // Out of each outer plate's hole.
      ...[-1, 1].map((s) => {
        const from = 24 * k + 11 * z + (SET.face - HOLE * SET.w) * z
        return { fill: 'bar' as const, x: s > 0 ? cx + from : cx - half, y: line - 4, w: Math.max(0, half - from), h: 8, r: 3 }
      }),
    ]
  })
  return one ? pair : [{ fill: 'shelf', x: 18, y: line + 26 * k, w: width - 36, h: 9, r: 5 }, ...pair]
}

export function stillShapes(still: Still, width: number, size: RowSize): Shape[] {
  if (still.rod) return [{ fill: 'bar', x: 0, y: size.line - BAR_H / 2, w: width, h: BAR_H, r: 3 }]
  if (still.picture === 'dumbbells') return dumbbells(still, width, size)
  // Gear stands where the dumbbells' shelf is, a point down.
  const down = size.box / ROW.tall.box
  const k = RACK_SCALE * down
  return sized(pictureShapes(still.picture, { weight: still.lbs, heaviest: still.heaviest }, width / k), k, 0, down)
}

/* ---- a workout as a bar, one plate for each set ---- */

// The plates standing on a bar, as they were drawn: 66 high and 44 wide, one every 13.4.
const SET = { d: 66, w: 44, face: 5.94, pitch: 13.4 }
// Where the first plate's middle stands, and how far the bar runs past the last one.
const LEAD = 18
export const SLEEVE_H = 40
// The picture stands a little taller than the plate in it.
const PICTURE_H = 70 / 66

/**
 * A new colour for each exercise, a plate for each of its sets; between two exercises the bar shows
 * for a hair, so they can be counted. Never wider than `width`: then all of it gets smaller. `from`
 * is where the bar comes in, left of 0 when it runs off the page.
 */
export function sleeveShapes(groups: number[], width: number, tail: number, from = 0, tall: number = SLEEVE_H): Shape[] {
  if (!groups.length || !(width > 0)) return []
  const sets = groups.reduce((a, b) => a + b, 0)
  let h = tall
  const wide = ((sets - groups.length) * SET.pitch + groups.length * SET.w) * h / SET.d + (groups.length - 1) * h * 0.07
  if (wide + LEAD + 16 > width) h *= (width - LEAD - 16) / wide
  const z = h / SET.d
  const w = SET.w * z
  const rod = Math.max(3, h * 0.16)
  const y = tall / 2 + 2 - rod / 2
  let x = LEAD
  let last = 0
  const plates: Shape[] = []
  // Where the bar comes out of a plate: a little inside its hole.
  const out = () => last + (SET.face - HOLE * SET.w) * z
  groups.forEach((n, k) => {
    for (let j = 0; j < n; j++) {
      plates.push({ image: SLEEVE_PLATES[k % SLEEVE_PLATES.length], x: x - w / 2, y: (tall + 4 - h * PICTURE_H) / 2, w, h: h * PICTURE_H })
      last = x
      x += SET.pitch * z
    }
    x += (SET.w - SET.pitch) * z + h * 0.07
    // Between two exercises the hole is in the open: the bar comes out of it to the next plate.
    if (k < groups.length - 1 && n > 0) plates.push({ fill: 'bar', x: out(), y, w: x - out(), h: rod, r: rod / 2 })
  })
  const end = Math.min(width, last + w / 2 + tail)
  return [
    { fill: 'bar', x: from, y, w: last - from, h: rod, r: rod / 2 },
    ...plates,
    { fill: 'bar', x: out(), y, w: Math.max(0, end - out()), h: rod, r: rod / 2 },
  ]
}

/* ---- the tower ---- */

export interface TowerLayout {
  /** From one plate to the next, and the pale stack's. */
  pitch: number
  height: number
  plates: { image: number; x: number; y: number; w: number; h: number }[]
  before: { image: number; x: number; y: number; w: number; h: number }[]
  /** Too few plates to hold the words beside them. */
  short: boolean
  /** The top of the pale stack, for its words. */
  beforeTop: number
  centre: number
}

const FOOT = 15
const BEFORE_AT = 0.62
const MAIN_X = 0.44
const BEFORE_X = 0.17
const MOST_HIGH = 420
const SHORT = 120
export const WORDS_ROOM = 80

/** Where the plates of a tower stand, newest first. Width goes with the pounds moved. */
export function towerLayout(
  plates: { lbs: number; colour: number }[], before: number[], width: number, pitched: 'm' | 't' | 'y', dark: boolean,
  /** From one plate to the next, for a page that gives the tower its own height. */
  step?: number,
): TowerLayout {
  const base = pitched === 'm' ? 17 : pitched === 't' ? 10.2 : 8.6
  const [lo, hi] = pitched === 'm' ? [104, 134] : [109, 116]
  const pitch = step ?? Math.min(base, MOST_HIGH / Math.max(1, plates.length))
  const all = [...plates.map((p) => p.lbs), ...before]
  const least = Math.min(...all)
  const most = Math.max(...all)
  const wide = (lbs: number) => (most > least ? lo + ((lbs - least) / (most - least)) * (hi - lo) : (lo + hi) / 2)
  const beforePitch = Math.min(base * BEFORE_AT, MOST_HIGH / Math.max(1, before.length))
  const stacked = Math.max(plates.length * pitch, before.length * beforePitch)
  // Under a few plates there is no room beside them for the words: they stand over the stack.
  const short = stacked < SHORT
  const height = Math.max(150, stacked + 66) + (short ? WORDS_ROOM : 0)
  const place = (cx: number, step: number, count: number) => (image: number, w: number, i: number) => {
    const h = (w * 58) / 132
    return { image, x: cx * width - w / 2, y: height - FOOT - (count - 1 - i) * step - h, w, h }
  }
  const main = place(MAIN_X, pitch, plates.length)
  const pale = place(BEFORE_X, beforePitch, before.length)
  return {
    pitch,
    height,
    short,
    centre: MAIN_X * width,
    plates: plates.map((p, i) => main(WIDE[p.colour], wide(p.lbs), i)),
    before: before.map((lbs, i) => pale(WIDE_BEFORE[dark ? 'dark' : 'light'], wide(lbs) * BEFORE_AT, i)),
    beforeTop: before.length ? FOOT + (before.length - 1) * beforePitch + 40 : 0,
  }
}
