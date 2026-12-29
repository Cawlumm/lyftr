import type { ThingKey } from './heights'

// The outlines of the things he passes, in cm: x to the right from the side that is towards him, y up
// from the ground. Simple shapes of our own, on the same scale as the stack.
export interface Outline {
  w: number
  /** Drawn round, and filled a little. */
  d: string
  /** Lines inside it. */
  lines?: string
}

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`
const range = (from: number, to: number, by: number) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by)

// A tower with a board out to the left, and the lower boards every tower has.
const tower = (h: number): Outline => ({
  w: 330,
  d: `${box(0, h - 22, 330, 22)}${box(170, 0, 26, h - 22)}${box(290, 0, 26, h - 22)}`,
  lines: range(60, h - 80, 70).map((y) => `M196 ${y}h94`).join(''),
})

/** A step of any length, its far end rounded. */
export const stepOf = (w: number): Outline => ({ w, d: `M0 0V18H${w - 5}a5 5 0 0 0 5 -5V0z`, lines: `M0 13h${w}` })

export const OUTLINES: Record<ThingKey, Outline> = {
  step: stepOf(90),
  bench: { w: 34, d: `M3 33h28a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3z${box(13, 5, 8, 28)}${box(2, 0, 30, 5)}` },
  table: { w: 80, d: `${box(0, 71, 80, 5)}${box(5, 0, 5, 71)}${box(70, 0, 5, 71)}`, lines: 'M10 60h60' },
  counter: { w: 120, d: `${box(0, 87.5, 120, 4)}${box(4, 10, 116, 77.5)}${box(10, 0, 110, 10)}`, lines: 'M60 10v77.5M50 45v14M70 45v14' },
  car: {
    w: 184,
    d: `M0 24V84Q8 98 22 103L42 137Q47 144.5 60 144.5H124Q137 144.5 142 137L162 103Q176 98 184 84V24z${box(12, 0, 26, 24)}${box(146, 0, 26, 24)}`,
    lines: `M34 103L52 135H132L150 103zM12 76h30M142 76h30${box(58, 46, 68, 18)}`,
  },
  door: { w: 91, d: box(0, 0, 91, 203), lines: `${box(14, 112, 63, 72)}${box(14, 20, 63, 74)}M8 100h9` },
  pullup: { w: 120, d: `${box(0, 0, 7, 229)}${box(113, 0, 7, 229)}${box(7, 214, 106, 4)}`, lines: 'M0 6h120' },
  hoop: { w: 170, d: `${box(60, 290, 6, 107)}${box(140, 0, 16, 330)}`, lines: 'M0 305h60M4 305l9-42h26l9 42M66 325h74M66 345l74-25' },
  elephant: {
    w: 620,
    d: 'M600 300Q620 180 575 120V0H485V125H290V0H200V150Q175 120 150 160L135 40Q125 0 80 12L88 42Q105 42 102 160 55 230 85 320 120 385 200 376 290 396 380 396 540 396 600 300z',
    lines: 'M195 352Q270 340 255 235 215 185 175 240M120 285h-2M600 290Q626 230 606 170',
  },
  bus: { w: 252, d: 'M0 40h252v375a24 24 0 0 1-24 24H24a24 24 0 0 1-24-24zM22 0h34v40H22zM196 0h34v40h-34z', lines: `${box(22, 275, 208, 105)}${box(22, 120, 208, 100)}M0 247h252` },
  board5: tower(500),
  giraffe: {
    w: 330,
    d: 'M8 520l34 22 14 28 8-2-4-26 20-16 70-222 118-34q26-6 34-30l16-240h-22l-22 150-92 12-14-162h-22l2 190-20 60-54 210-30 8-36 34z',
  },
  stone: { w: 240, d: 'M12 0h216l-14 330-16 325H40L22 330z' },
  moon: {
    w: 640,
    d: `${box(130, 180, 380, 165)}M190 345L160 470 220 600H420L480 470 450 345z${box(314, 600, 10, 98.5)}M130 330L22 20H0V0H75V20H50L160 180zM510 330L618 20H640V0H565V20H590L480 180z`,
    lines: 'M235 530h62l-31-52zM405 530h-62l31-52zM250 180v165M390 180v165',
  },
  sign: {
    w: 520,
    d: `${box(120, 0, 16, 330)}${box(384, 0, 16, 330)}M0 450Q140 540 260 640 380 540 520 450 380 380 260 270 140 380 0 450zM260 762l15-40h41l-33-25 13-41-36 25-36-25 13 41-33 25h41z`,
    lines: 'M150 480h220M110 445h300M170 410h180',
  },
  house: { w: 760, d: 'M0 510L380 808 760 510H700V0H60V510z', lines: `${box(330, 0, 100, 210)}${box(130, 90, 120, 130)}${box(510, 90, 120, 130)}${box(130, 350, 120, 130)}${box(510, 350, 120, 130)}` },
  lamp: { w: 220, d: `${box(196, 0, 18, 860)}M0 896h70v18H0z`, lines: 'M205 860q-6 48-60 48H70' },
  board10: tower(1000),
  pole: { w: 240, d: `${box(108, 0, 24, 1036)}${box(0, 950, 240, 16)}${box(30, 860, 180, 16)}`, lines: 'M14 966v22M60 966v22M180 966v22M226 966v22' },
  monster: { w: 1000, d: box(0, 0, 1000, 1133), lines: `${box(140, 60, 720, 270)}M140 195h720M320 60v270M500 60v270M680 60v270M0 1050h1000M900 330v720M930 330v720` },
  jet: {
    w: 1000,
    d: 'M0 440L240 480 130 1229H285L560 520H1000V130H640z',
    lines: 'M60 425L330 400 390 430M640 390v36M720 390v36M800 390v36M880 390v36M960 390v36',
  },
  dinosaur: {
    w: 1250,
    d: 'M0 1255Q30 1327 95 1327 150 1320 165 1265L330 720Q420 640 560 620 760 590 900 440 1080 260 1250 210 1060 190 900 300L860 0H770L750 260Q620 300 520 290L500 0H410L400 330Q300 420 250 620L95 1230Q40 1225 0 1255z',
  },
  goalpost: { w: 564, d: `${box(0, 305, 12, 1067)}${box(552, 305, 12, 1067)}${box(0, 293, 564, 12)}${box(273, 0, 18, 293)}` },
  wall: { w: 600, d: box(0, 0, 600, 1500), lines: `M300 0v1500${range(110, 1400, 140).map((y, i) => `M${i % 2 ? 90 : 190} ${y}l30 34h-60zM${i % 2 ? 390 : 490} ${y}l30 34h-60z`).join('')}` },
  building: { w: 620, d: box(0, 0, 620, 1550), lines: `${box(255, 0, 110, 220)}${range(410, 1340, 310).flatMap((y) => [70, 255, 440].map((x) => box(x, y, 110, 150))).join('')}${box(70, 90, 110, 150)}${box(440, 90, 110, 150)}` },
  duck: {
    w: 1500,
    d: 'M230 690Q130 90 600 0H1020Q1450 80 1500 800 1290 620 1080 700 990 760 990 880 1080 1040 1060 1260 1010 1650 670 1650 310 1640 275 1270L60 1190Q0 1130 80 1070L300 1040Q340 920 400 860 270 800 230 690z',
    lines: 'M690 500Q900 230 1200 480 1010 600 690 500M500 1340a32 32 0 1 0 64 0a32 32 0 1 0-64 0M80 1130L300 1150',
  },
  shuttle: {
    w: 1760,
    d: `M40 400V880L0 1737H225L480 900H1350Q1700 850 1760 560 1740 430 1550 400z${box(330, 0, 34, 400)}${box(1420, 0, 34, 400)}`,
    lines: 'M40 480H900L1200 400M480 900V800H1300M1440 780l90-40',
  },
  board20: tower(2000),
  board27: tower(2700),
}
