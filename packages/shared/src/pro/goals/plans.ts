// The two goal plans as data. Every number carries where it comes from:
//   STUDY            a study or position stand
//   SEVERAL COACHES  two or more coaching sources agree
//   ONE COACH        one coach or official body
//   GUESS            ours, on the careful side; no source
// No coach or physiotherapist has read the pull-up plan. The bench goal is on hold and not here.

export type Goal = 'pushups' | 'pullup'

/** What a logged exercise is to a goal. The caller says which of its exercises is which. */
export const MOVES = [
  'wall_pushup', 'counter_pushup', 'sofa_pushup', 'bench_pushup', 'low_step_pushup',
  'floor_pushup', 'knee_pushup',
  // Hangs and holds are logged by time. A lowering set holds its repetitions and, in `duration`,
  // the seconds each one took. A dumbbell, bag, high or inverted row are all 'row'.
  'feet_hang', 'hang', 'scap_pull', 'row', 'top_hold', 'lowering', 'assisted_pullup', 'pullup',
] as const
export type Move = (typeof MOVES)[number]

export const TIMED: readonly Move[] = ['feet_hang', 'hang', 'top_hold']

export interface Work {
  move: Move
  sets: number
  /** Repetitions, or seconds for a timed move. */
  min: number
  max: number
  rest: number
}

/** A set count and value that passes: `sets` sets of the move, each at least `value`. */
export interface Need {
  move: Move
  sets: number
  value: number
  /** For a lowering: seconds each repetition must take. */
  seconds?: number
}

export interface Step {
  step: number
  work: Work[]
  /** Any one of these groups passes the step; all needs of a group at once. */
  test: Need[][]
}

/** Two sessions running pass a step. STUDY (load rule) / GUESS for using it here. */
export const PASSES_NEEDED = 2

/** SEVERAL COACHES: two minutes between push-up sets. */
const REST = 120
/** STUDY: 2 to 3 minutes for the first lift, 1 to 2 for the rest. */
const FIRST = 180
const OTHER = 90

/** 3 sets (STUDY) of 6 to 12 (GUESS). */
const heights = (step: number, move: Move, test: Need[][] = [[{ move, sets: 3, value: 12 }]]): Step =>
  ({ step, work: [{ move, sets: 3, min: 6, max: 12, rest: REST }], test }) // test 3 x 12: GUESS

export const PUSHUPS: readonly Step[] = [
  heights(1, 'wall_pushup'),
  heights(2, 'counter_pushup'), // about 90 cm: ONE COACH
  heights(3, 'sofa_pushup'), // about 60 cm: STUDY (load), sofa arm or rail instead of a table: GUESS
  heights(4, 'bench_pushup'), // about 45 cm: GUESS
  // About 30 cm: STUDY (load). The floor push-up on top: GUESS.
  heights(5, 'low_step_pushup', [[{ move: 'low_step_pushup', sets: 3, value: 12 }, { move: 'floor_pushup', sets: 1, value: 1 }]]),
  { step: 6, work: [{ move: 'floor_pushup', sets: 3, min: 2, max: 5, rest: REST }], test: [[{ move: 'floor_pushup', sets: 3, value: 5 }]] }, // GUESS
  { step: 7, work: [{ move: 'floor_pushup', sets: 3, min: 5, max: 8, rest: REST }], test: [[{ move: 'floor_pushup', sets: 1, value: 10 }]] }, // GUESS
]

/** Step 6 before three in a row. Singles, one minute apart, up to 5: GUESS. */
export const SINGLES = { sets: 5, rest: 60, sets_from: 3 }
/** Low step after the floor work, up to about 24 in all: GUESS. */
export const TOP_UP = { move: 'low_step_pushup' as Move, total: 24, sets: 3, min: 3, max: 12 }

/** 3 x 5 with the feet helping: GUESS. Also where there is no row at all, from step 2. */
export const HELPED: Work = { move: 'assisted_pullup', sets: 3, min: 5, max: 5, rest: OTHER }

const row = (min: number, max: number): Work => ({ move: 'row', sets: 3, min, max, rest: OTHER }) // SEVERAL COACHES

export const PULLUP: readonly Step[] = [
  {
    step: 1,
    work: [{ move: 'feet_hang', sets: 3, min: 10, max: 20, rest: FIRST }, row(8, 8)], // GUESS
    test: [[{ move: 'hang', sets: 1, value: 20 }]], // GUESS
  },
  {
    step: 2,
    work: [
      { move: 'hang', sets: 3, min: 5, max: 30, rest: FIRST },
      { move: 'scap_pull', sets: 3, min: 8, max: 8, rest: OTHER }, // ONE COACH
      // Feet-helped, beside the hang, so that nobody is stuck on hanging alone: GUESS.
      HELPED,
      row(8, 12),
    ],
    // Hang 30 s: SEVERAL COACHES. Row 3 x 8: ONE COACH.
    test: [[{ move: 'hang', sets: 1, value: 30 }, { move: 'row', sets: 3, value: 8 }]],
  },
  {
    step: 3,
    work: [{ move: 'top_hold', sets: 4, min: 5, max: 15, rest: FIRST }, row(8, 12)], // ONE COACH
    test: [[{ move: 'top_hold', sets: 3, value: 10 }]], // GUESS
  },
  {
    step: 4,
    work: [{ move: 'lowering', sets: 3, min: 2, max: 4, rest: FIRST }, row(8, 12)],
    test: [[{ move: 'lowering', sets: 3, value: 3, seconds: 5 }]], // SEVERAL COACHES
  },
  {
    step: 5,
    work: [
      { move: 'assisted_pullup', sets: 3, min: 3, max: 5, rest: FIRST }, // SEVERAL COACHES
      { move: 'lowering', sets: 3, min: 2, max: 3, rest: OTHER },
    ],
    // ONE COACH, both.
    test: [[{ move: 'assisted_pullup', sets: 1, value: 5 }], [{ move: 'lowering', sets: 1, value: 1, seconds: 8 }]],
  },
  {
    step: 6,
    work: [
      { move: 'pullup', sets: 1, min: 1, max: 1, rest: FIRST },
      { move: 'assisted_pullup', sets: 3, min: 3, max: 5, rest: FIRST },
      { move: 'lowering', sets: 3, min: 2, max: 3, rest: OTHER },
    ],
    test: [[{ move: 'pullup', sets: 1, value: 1 }]], // SEVERAL COACHES
  },
]

export const PLANS: Record<Goal, readonly Step[]> = { pushups: PUSHUPS, pullup: PULLUP }

/** Whether this app has the goal: a later one on the same account may have more. */
export const isGoal = (goal: unknown): goal is Goal => typeof goal === 'string' && Object.prototype.hasOwnProperty.call(PLANS, goal)
/** Whether this app has that step of it. */
export const isStep = (goal: Goal, step: unknown): step is number => Number.isInteger(step) && (step as number) >= 1 && (step as number) <= PLANS[goal].length
export const isMove = (move: unknown): move is Move => (MOVES as readonly unknown[]).includes(move)

/** Lowerings, by level: the repetitions of each set, and seconds each. The first level is where
 *  everyone starts (GUESS), no level adds more than two repetitions (GUESS), 12 at most (GUESS). */
export const LOWERINGS: Record<4 | 5, readonly { reps: number[]; seconds: number }[]> = {
  4: [
    { reps: [2, 2], seconds: 3 },
    { reps: [2, 2, 2], seconds: 3 },
    { reps: [3, 3, 2], seconds: 4 },
    { reps: [3, 3, 3], seconds: 5 },
    { reps: [4, 3, 3], seconds: 5 },
    { reps: [4, 4, 4], seconds: 5 }, // build to 3 x 4 at 5 s: SEVERAL COACHES
  ],
  5: [
    { reps: [2, 2], seconds: 3 },
    { reps: [2, 2, 2], seconds: 4 },
    { reps: [3, 3, 2], seconds: 5 },
    { reps: [3, 3, 3], seconds: 6 }, // 3 x 3 at 6 s: GUESS
  ],
}

/** A first full hang on the way to 20 s: GUESS. Offered once every feet-helped hang is this long. */
export const HANG_TRY = { from: 12, first: 10 }
/** Seconds a hang grows by, a session: GUESS. */
export const HANG_BY = 3
/** Knees where nothing is safe to lean on at steps 2 and 3. 49% of bodyweight, more than the sofa arm
 *  (STUDY), so a lower range, and the top of it passes the step (GUESS). */
export const KNEES = { min: 3, max: 8 }
/** The best hang assumed for somebody who started at step 2: the start test said 20 s or more. */
export const ASSUMED_HANG = 20

export const LIMITS = {
  /** STUDY: two or more a week. GUESS: three at most. */
  perWeek: 2,
  maxPerWeek: 3,
  /** GUESS: lowerings in at most two sessions a week. */
  loweringPerWeek: 2,
  /** ONE COACH: 48 hours between. */
  daysApart: 2,
  /** Decided: hours between two goal sessions too, whatever the calendar says. */
  hoursApart: 36,
  /** GUESS: this many working sets of pressing or pulling is a hard day. */
  hardSets: 3,
  /** GUESS, all five breaks. */
  eased: 10,
  stepBack: 21,
  retest: 56,
  /** Decided: a start test with no session after it is asked again when older than this. */
  testGood: 21,
  /** Decided: after a failed try at a plate, days before the same one again. */
  retryDays: 7,
  /** Decided: the best of this many sessions at a step against the best before them. */
  plateau: 8,
  /** GUESS. */
  missesInRow: 3,
  deloadDays: 7,
  noGain: 6,
  /** Push-ups between two heights: sessions with no gain before the half step is offered. GUESS. */
  halfStep: 3,
  /** "Four left" as effort: RPE 6 or lower. */
  easyRpe: 6,
  /** Decided: a week, and never fewer than two workouts. */
  freeDays: 7,
  freeSessions: 2,
}
