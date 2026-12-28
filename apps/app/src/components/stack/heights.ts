// The stack has a true height: a 20 kg competition plate is 55 mm thick and 450 mm across, and every
// plate is one of those. So he really does stand as high as these things, when the plates say so.
// Where a thing has no one height, the usual one is taken.
export const PLATE_CM = 5.5
export const PLATE_ACROSS_CM = 45

export interface Thing {
  key: string
  /** Its top, or the part of it that is named, in cm. */
  cm: number
}

// Where each height is from stands beside it.
export const THINGS = [
  { key: 'step', cm: 18 }, // 7 in, usual; the US residential code (IRC R311.7) allows up to 7 3/4
  { key: 'bench', cm: 43 }, // powerlifting rules (IPF): 42 to 45
  { key: 'table', cm: 76 }, // 30 in, the usual dining table (angi.com, wayfair.com: 28 to 30)
  { key: 'counter', cm: 91.5 }, // 36 in, the US standard (bobvila.com)
  { key: 'car', cm: 144.5 }, // a mid-size sedan, Toyota Camry 2025, 56.9 in (edmunds.com)
  { key: 'door', cm: 203 }, // 80 in, the US standard (bobvila.com)
  { key: 'pullup', cm: 218 }, // the bar of a 90 in power rack, 86 in (bellsofsteel.us)
  { key: 'hoop', cm: 305 }, // 10 ft, NBA rules
  { key: 'elephant', cm: 396 }, // at the shoulder, the largest measured (guinnessworldrecords.com)
  { key: 'bus', cm: 439 }, // a London double-decker, New Routemaster (Wikipedia)
  { key: 'board5', cm: 500 }, // World Aquatics
  { key: 'giraffe', cm: 570 }, // the tallest living one (guinnessworldrecords.com)
  { key: 'stone', cm: 655 }, // stone 56, above the ground (stonesofstonehenge.org.uk)
  { key: 'moon', cm: 698.5 }, // Apollo lunar module, legs out, 22 ft 11 in (NASA, Apollo News Reference)
  { key: 'sign', cm: 762 }, // 25 ft (University of Nevada, Las Vegas, neon survey)
  { key: 'house', cm: 808 }, // with an attic, 26 1/2 ft, usual (planner5d.com and others: 20 to 30)
  { key: 'lamp', cm: 914 }, // 30 ft, usual; 25 to 50 stand along roads
  { key: 'board10', cm: 1000 }, // World Aquatics
  { key: 'pole', cm: 1036 }, // a 40 ft pole, 6 ft of it in the ground, usual (Wikipedia, Utility pole)
  { key: 'monster', cm: 1133 }, // the left field wall at Fenway Park, 37 ft 2 in (mlb.com)
  { key: 'jet', cm: 1229 }, // Boeing 737 MAX 8, 40 ft 4 in (boeing.com)
  { key: 'dinosaur', cm: 1327 }, // the tallest skeleton on show, Museum für Naturkunde Berlin
  { key: 'goalpost', cm: 1372 }, // American football, 10 ft and 35 ft above it (NFL rules)
  { key: 'wall', cm: 1500 }, // speed climbing (IFSC rules)
  { key: 'building', cm: 1550 }, // five floors of 3.1 m, usual
  { key: 'duck', cm: 1650 }, // Hofman's Rubber Duck, Hong Kong 2013 (globalnews.ca)
  { key: 'shuttle', cm: 1737 }, // on the runway, 57 ft (NASA)
  { key: 'board20', cm: 2000 }, // high diving, women (World Aquatics)
  { key: 'board27', cm: 2700 }, // high diving, men (World Aquatics)
] as const satisfies readonly Thing[]

export type ThingKey = (typeof THINGS)[number]['key']
export type HighThing = (typeof THINGS)[number]

/** Plates until he stands at least that high. */
export const platesFor = (thing: Thing): number => Math.ceil(thing.cm / PLATE_CM)

export interface Reached {
  /** The highest thing he is up to. */
  last?: HighThing
  next?: HighThing
  /** Plates still to go to it. */
  more: number
}

export function reached(plates: number): Reached {
  const i = THINGS.findIndex((t) => platesFor(t) > plates)
  if (i < 0) return { last: THINGS[THINGS.length - 1], more: 0 }
  return { last: THINGS[i - 1], next: THINGS[i], more: platesFor(THINGS[i]) - plates }
}
