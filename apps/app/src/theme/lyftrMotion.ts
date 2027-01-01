import { Easing, ReduceMotion } from 'react-native-reanimated'

// Every tuning number of the Lyftr barbell and of the screens that move with it: onboarding, sets in a
// workout and the mascot on the signed-out screens. Edit here to change the feel; nothing that draws or moves them
// holds a number of its own.
//
// Springs are stiffness/damping with mass 1 (Reanimated's own default mass is 4). `velocity` is in
// units per second of the value it moves. Distances are px, up is negative; angles are degrees,
// positive turns clockwise (the right end goes down).
//
// Reanimated drops a spring's starting velocity when it points away from the target, so a bounce
// off a value the bar already rests at is written as a short timing to its peak, then the spring.

// Reanimated cuts every animation short when the OS asks for less motion. A short fade that stands in
// for a move under that setting passes this, so it is a fade and not a jump.
export const FADE_ALWAYS = ReduceMotion.Never

const spring = (stiffness: number, damping: number) => ({ stiffness, damping, mass: 1 })

export const LYFTR_BAR = {
  // The bar as progress. `y` is its centre below the safe area, `width` its length; `band` is the
  // height it takes. `compact` is for a screen with less than `compactUnder` px between the insets.
  header: {
    y: 40, width: 100, band: 76,
    compact: { y: 30, width: 74, band: 58 },
    compactUnder: 640,
  },
  // The bar at full size: where its centre sits, as a share of the screen height.
  building: { centre: 0.465 },
  // One answer on its way from its card to the bar.
  flight: {
    ms: 480, msPerPx: 0.22, freePx: 170, maxMs: 560,
    /** Share of the flight spent as the card's object; the rest is a pair of plates. */
    split: 0.36,
    /** When the left plate lands; the right one lands at 1. */
    leftLands: 0.87,
    /** Where in its own path a plate has turned edge on again (`big`: landing on the full-size bar). */
    shut: 0.84, shutBig: 0.64,
    /** How far round to its face a plate turns, 1 being square on. */
    face: 0.94,
    backMs: 360, backMinMs: 140,
  },
  // What the bar does as a pair lands: it sinks, tips to the first plate, levels with the second.
  land: {
    dipIn: 60, dipOut: 150,
    header: { dip: 5, tilt: 4.5, kick: 45, into: spring(240, 11), level: spring(210, 8.5), whip: 9 },
    big: { dip: 7, tilt: 3.5, kick: 25, into: spring(170, 10), level: spring(170, 7), whip: 7 },
  },
  unload: { lift: 3, upMs: 70, backMs: 200, kick: 45, whip: -6 },
  // How far the bar sags with 0 to 3 pairs on. 1 is the app icon.
  bend: { rest: [0, 0.3, 0.55, 0.8, 1], spring: spring(260, 9), /** Plates ride the bar's ends as it whips, icon units per unit of bend. */ ride: -4.5 },
  // Header to full size, and between steps.
  drop: { delay: 30, y: spring(120, 16), scale: spring(120, 15) },
  travel: { x: spring(200, 26), y: spring(220, 25), scale: spring(220, 27) },
  // The bar's own entrance: the app mark's barbell sheds its plates and becomes one to load.
  intro: { x: spring(190, 22), y: spring(260, 20), scale: spring(170, 16), shedMs: 330, shedDelay: 90, tilt: -5, tiltMs: 110, straightenAt: 150, outlinesAt: 260, outlinesMs: 180 },
  // Waiting on a slow server.
  rock: { after: 1000, deg: 1.3, cycleMs: 1700 },
  // The plan is ready: load up, jump, land as the app icon, hop once more.
  ready: {
    loadMs: 120, loadDip: 16, loadBend: 1.55,
    jumpPx: 96, jumpMinPx: 36, upMs: 250, downMs: 200, airBend: 0.15,
    tilt: [-5, 4], apart: 1,
    icon: 264, tile: { from: 0.8, spring: spring(420, 17) }, landBend: 1.65, squash: 1,
    pauseMs: 70, hopPx: 30, hopUpMs: 140, hopDownMs: 120, hopBend: 1.3, hopSquash: 0.8,
    sparkMs: 420, restMs: 150,
  },
  // No plan came back: it stays at full size, `centre` of the screen high, tips over and goes grey.
  failed: { centre: 0.43, tilt: -7, bend: 0.55, spring: spring(170, 10), greyMs: 200, backMs: 160 },
  // Full size back up to the header, as the plan opens under it.
  press: { dip: 12, dipMs: 80, bend: 1.3, delay: 60, y: spring(230, 26), scale: spring(210, 26), tileMs: 80 },
  skipMs: 160,
  /** Stand-in for every move under reduced motion: a short fade. */
  reducedMs: 150,
} as const

const R = LYFTR_BAR.ready
/** From "the plan is ready" to its icon landing, and to moving on. */
export const READY_LANDS_MS = R.loadMs + R.upMs + R.downMs
export const READY_MS = READY_LANDS_MS + R.pauseMs + R.hopUpMs + R.hopDownMs + R.restMs

// One onboarding step giving way to the next. The new one takes taps from the first frame.
export const STEP_MOTION = {
  out: { ms: 90, y: -14 },
  // Blocks arrive in reading order: how far below each starts, and when.
  arrive: { y: [18, 34, 30, 26, 22, 20], delay: [70, 92, 112, 130, 145, 157], fadeMs: 140, spring: spring(320, 26) },
  // Nothing was answered: everything together, barely moving.
  quiet: { y: 6, delay: 60, ms: 180 },
  // The next question's words wait for the answer flying over their place to land.
  heading: { delay: 420, fadeMs: 180 },
  // Into Building the words wait for the bar to pass them.
  buildingDelay: 100,
  chromeMs: 160, chromeOutMs: 110,
  // The icon's tile turns into the first workout's card, which follows the bar up.
  card: { scale: spring(260, 24), scaleDelay: 60, y: spring(210, 24), yDelay: 80, fadeMs: 110, rows: [90, 137, 180, 220, 254], rowY: 18, rowSpring: spring(260, 22), titleDelay: 240, restDelay: 260 },
  reduced: { outMs: 80, inMs: 150, delay: 60 },
} as const

// The mascot between Welcome and the corner of the sign-in screens.
// The end of y's spring is the landing. Reanimated's own threshold waits half a second after he has
// visibly stopped.
export const MASCOT_MOTION = { x: spring(230, 25), y: { ...spring(135, 18), energyThreshold: 1e-5 }, scale: spring(210, 23), leanDeg: 9, leanMs: 130, leanSpring: spring(150, 9), formDelay: 20, washMs: 320, swapMs: 150 } as const

// The walk up the weight hill: each picture of a step is up for stepMs, `steps` are indexes into
// WALK_FRAMES with `rest` the one he ends standing on, and `back` is how far behind today he sets off, px.
export const MASCOT_WALK = { stepMs: 140, steps: [0, 1, 2, 1, 0, 1, 2, 1], rest: 2, back: 56 } as const

// The mascot on Welcome: he jumps up into the screen when the app opens, and hops when tapped. Heights
// are shares of his picture; a squash is how much shorter he gets, a stretch how much taller.
export const WELCOME_MOTION = {
  arrive: { delayMs: 180, over: 0.13, upMs: 380, downMs: 230, stretch: 0.1 },
  hop: { crouch: 0.09, crouchMs: 70, over: 0.12, upMs: 170, downMs: 150, stretch: 0.07, leanDeg: 7, leanSpring: spring(170, 9) },
  land: { squash: 0.14, inMs: 65, spring: spring(280, 11) },
  /** A picture that has not come by now: he is put in his place without it. */
  giveUpMs: 2500,
} as const

// The buddy's entrance, when the app is opened signed out. His own times are in the
// pictures' data (auth/entrance); these are what the page does about them.
export const ENTRANCE_MOTION = {
  /** His pictures are not there by now: the quick jump instead, and the entrance another time. */
  giveUpMs: 700,
  /** Where the screen is wider than the column he runs in, he fades in at its edge. */
  fadeInMs: 150,
  // The headline: up and back as he lands, along with him and back as he skids.
  headline: { hopPx: 5, hopMs: 420, nudgePx: 6, nudgeMs: 560 },
  // The light behind him, as he says hi: a second one over it that swells and goes.
  bloom: { ms: 800, rise: 0.3, from: 0.85, to: 1.25 },
  // Sizes and places are shares of his picture. A puff each side as he lands; while he skids, puffs
  // left behind him and a little spray ahead of his heels.
  dust: {
    lifeMs: 460,
    risePx: 14,
    w: [0.08, 0.27],
    h: [0.05, 0.18],
    land: { out: 0.16, drift: 0.13, alpha: 1 },
    trail: { out: 0.08, drift: 0.13, alpha: 0.8 },
    spray: { out: 0.05, drift: 0.07, alpha: 0.6 },
  },
} as const

// A workout done: the bar drops in, he comes up behind it with his hands on
// it, and lifts. The lift itself is pictures on their own clock (ui/brand/liftFrames), and the page
// follows it: `sinkAt` and `driveAt` are times on that clock.
export const FINISH_MOTION = {
  fall: { x: spring(190, 22), scale: spring(170, 18), upMs: 90, upPx: 14, downMs: 230 },
  land: { dip: 5, dipInMs: 45, dipOutMs: 120, whip: 0.45, whipMs: 60 },
  // He rises from behind the bar, which hides where he comes from; then his own bar takes over.
  rise: { from: 0.3, spring: spring(330, 19), fadeMs: 50, swapAt: 130, swapMs: 70 },
  /** From the landing to the lift's first picture. */
  liftAfter: 200,
  drive: { sinkAt: 260, sinkMs: 240, sink: 5, driveAt: 545, upMs: 190, up: -14, spring: spring(250, 12), /** A tap for one more. */ pump: { sinkAt: 40, driveAt: 190, share: 0.5 } },
  swell: { by: 0.1, spring: spring(300, 13) },
  sparkMs: 440,
} as const

// Logging a set on the gym screen, the ordinary rung: the plate on the bar drops in, the bar gives,
// the big plate dips. 250 ms, and nothing waits for it.
export const GYM_SET = {
  dropPx: 24, dropMs: 110,
  // The workout's first set and an exercise's last: the plate flies up from the big one, larger.
  flightMs: 300, flightPx: 96, flightGrow: 0.7,
  barDip: 3.5, lastDip: 6, dipInMs: 40, barSpring: spring(900, 40),
  /** How far the big plate shrinks as it takes the tap; less when sets follow each other at once. */
  press: 0.975, quickPress: 0.985, pressMs: 50, pressSpring: spring(900, 42),
  // Holding a grip: it starts after this, then steps this often, in double steps after a dozen.
  holdAfterMs: 380, holdEveryMs: 110, holdDoubleAfter: 12,
} as const

// The two earned moments of the gym screen. A new best: the cream plate turns over, stands, and
// flies up to the bar. An exercise done: its plates close up and the next lift's plate rolls in.
export const GYM_MOMENT = {
  best: {
    turnMs: 190, bounce: spring(520, 18), from: 0.92,
    /** It stands this long, from the tap. */
    holdMs: 1100,
    flyMs: 260, flyPx: 170, flyScale: 0.16,
    threads: 12, threadMs: 520, threadPx: 34,
  },
  // A superset's two plates, one behind the other: after a set the front one goes round to the back.
  // `reach` is how far each is out to its side half way, a share of the plate, so they pass each other;
  // `up` (of 360) and `scale` are how the back one stands.
  hop: { ms: 320, reach: 0.4, up: 27, scale: 0.93, nameMs: 200 },
  done: { closeMs: 160, knockPx: 6, knock: spring(900, 34), rollMs: 500, rollPx: 360, rollDeg: 90 },
} as const

// The bar at the bottom: the mark under the lit button slides to the next one. No bounce to wait out.
export const TAB_MOTION = { marker: spring(520, 40) } as const

// Today's peg after a finished workout: its plates fall on one after another. Seen once, on Home,
// and nothing waits for it.
export const RACK_MOTION = { stepMs: 35, ms: 180 } as const

// The finish page: the session's own plates drop onto the bar one after another. All of them are on
// within `mostMs`, however many; haptics keep `buzzMs` apart, or they run into one buzz.
export const FINISH_BAR = { waitMs: 350, stepMs: 90, mostMs: 1100, dropMs: 170, dropPx: 46, buzzMs: 60, /** Not waited for longer than this. */ latestMs: 4000 } as const

// Home after a finished workout: its plate drops into the week, once. From how far above, px.
export const WEEK_DROP = { waitMs: 380, from: 30, fadeMs: 110, spring: spring(210, 17), landMs: 190, doneMs: 1100 } as const

// Progress: a plate sliding off a bar or back on, and the tower's last three coming down once.
export const PLATE_SLIDE = { distance: 90, offMs: 170, offStepMs: 50, onDelayMs: 120, onStepMs: 70, spring: spring(300, 25) } as const
/** One plate for another on a bar that is slid through: the old one stands until the new one does. */
export const PLATE_SWAP = { inMs: 90, holdMs: 110, outMs: 110 } as const
export const TOWER_DROP = { plates: 3, from: 210, delayMs: 60, stepMs: 170, spring: spring(240, 23) } as const

// A finished workout: he looks up, jumps, and its plate drops behind him onto the stack and is there
// to land on. Times are from the page opening; distances px, his jump a share of his picture.
export const STACK_MOTION = {
  /** He crouches, hops, and the plate slides in under him while he is up. */
  waitMs: 420, crouchMs: 110, crouch: 0.1,
  over: 0.5, upMs: 240, hangMs: 60, downMs: 230, stretch: 0.09,
  /** After he has left the old plate; the new one comes in a little higher and settles as it stops. */
  slideAfterMs: 70, slideMs: 400, lift: 7,
  squash: 0.13, squashMs: 60, spring: spring(300, 13),
  /** The stack gives under the plate, then a little under him. */
  dip: 4, dipHim: 3, dipMs: 45, dipSpring: spring(420, 15),
  poseMs: 90,
  /** The words that come with the landing are there by now, whatever became of the plate. */
  latestMs: 2600,
  /** He has passed something: the view pulls back until the next thing is in it. */
  pull: { waitMs: 750, ms: 900 },
  /** On Home the new number is there after this, and he hops once with it. */
  home: { waitMs: 380, over: 0.13, upMs: 190, downMs: 160 },
  fadeMs: 260,
} as const

// The Pro pages. He comes up from behind the sheet, `from` a share of his own height below his place;
// when Pro is on he jumps (and once more, lower) while the confetti falls.
export const PRO_MOTION = {
  rise: { ms: 420, from: 0.7 },
  jump: { height: 30, up: 220, down: 200 },
  confettiMs: 1100,
  // The preview: a scene stands for `sceneMs`; what happens in it begins after `leadMs`. The week stands
  // longer: its plan has to be read before it changes. The minutes count down, then a row leaves.
  preview: { sceneMs: 4000, weekMs: 5000, leadMs: 1100, readMs: 1800, countMs: 900, leaveAtMs: 2150, leaveMs: 520, changeMs: 440, outMs: 160, inMs: 220, slideMs: 340, staggerMs: 500, drawMs: 1200 },
  // The slider's thumb goes a little past the picked price and settles.
  slide: { duration: 380, easing: Easing.bezier(0.3, 1.25, 0.45, 1) },
} as const

// He comes up at the edge after a save, is there for a moment and goes.
export const MASCOT_PEEK = { size: 104, spring: spring(260, 22), inMs: 260, stayMs: 1300, outMs: 180 } as const
