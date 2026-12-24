import { trackingTypeOf } from './trackingType'

// What a lift is drawn as: the first rule that fits. `liftPictureOf` is the one reader. Equipment and
// tracking type come from the exercise. Words are read in the catalogue's English names only, so a
// person's own exercise reaches just the rules without words, and those claim nothing but the gear.

export type LiftPicture =
  | 'bar' | 'dumbbells' // loaded by the app
  | 'cable-bar' | 'cable-grip' | 'press' | 'legs' // a weight stack
  | 'kettlebell' | 'band' | 'ball' | 'ball-big' | 'box' | 'plate' | 'rings' | 'roller' | 'mat' | 'bag' | 'shoe'
  | 'doll-pull-up' | 'doll-hang' | 'doll-dip' | 'doll-push-up' | 'doll-plank' | 'doll-crunch' | 'doll-leg-raise' | 'doll-squat' | 'doll-stretch'

/** The felt figure: it is the mascot's colour, so the two never share a page. */
export const isFigure = (picture: LiftPicture): boolean => picture.startsWith('doll-')

interface PictureRule { eq?: readonly string[]; track?: readonly string[]; words?: RegExp; not?: RegExp; picture: LiftPicture }

const BODY = ['body-only', 'body only', 'bodyweight', 'none'] as const
const BODY_OR_OTHER = [...BODY, 'other'] as const

const PICTURE_RULES: readonly PictureRule[] = [
  // Covered on foot or on wheels, whatever the machine.
  { track: ['distance_time'], picture: 'shoe' },
  // Plates on a bar. A Smith machine's are too, and so are an axle's and a trap bar's.
  { eq: ['barbell', 'e-z-curl-bar', 'e-z curl bar'], picture: 'bar' },
  { eq: ['machine'], words: /^smith\b/i, picture: 'bar' },
  { eq: ['other'], words: /\b(trap bar|axle) deadlift\b/i, picture: 'bar' },
  { eq: ['dumbbell'], picture: 'dumbbells' },
  // A stack of slabs, and what one pulls or pushes.
  { eq: ['cable'], words: /pull-?downs?\b/i, not: /straight-arm|one arm/i, picture: 'cable-bar' },
  { eq: ['cable'], picture: 'cable-grip' },
  { eq: ['machine'], words: /\b(leg press|calf press|hack squats?|machine squat)\b/i, picture: 'legs' },
  { eq: ['machine'], picture: 'press' },
  { eq: ['kettlebells', 'kettlebell'], picture: 'kettlebell' },
  { eq: ['bands', 'band'], picture: 'band' },
  { eq: ['medicine-ball'], picture: 'ball' },
  { eq: ['exercise-ball'], picture: 'ball-big' },
  { eq: ['foam-roll'], picture: 'roller' },
  // Other gear that the name says.
  { eq: ['other'], words: /\b(suspended|with straps)\b|^ring /i, picture: 'rings' },
  { eq: ['other'], words: /-smr$/i, picture: 'roller' },
  { eq: ['other'], words: /\bplate\b|^svend press$/i, picture: 'plate' },
  { eq: ['other'], words: /\b(box|depth) (jump|skip|squat|shuffle)\b/i, picture: 'box' },
  { eq: ['other'], words: /\bband(s|ed)?\b/i, not: /pull-?up|it band/i, picture: 'band' },
  // The body is the weight. Only where the pose is what is done.
  { eq: BODY_OR_OTHER, words: /\bpull-?\s?ups?\b|\bpullups?\b|\bchins?-?(ups?)?$|\bchin\b.*\bup\b|\bmuscle up$/i, not: /chin to chest/i, picture: 'doll-pull-up' },
  { eq: BODY_OR_OTHER, words: /\bhanging\b|\bhang$/i, picture: 'doll-hang' },
  { eq: BODY_OR_OTHER, words: /\bdips?\b/i, not: /\bbench dips?\b/i, picture: 'doll-dip' },
  { eq: BODY_OR_OTHER, words: /\bpush[ -]?ups?\b/i, not: /handstand|side plank|depth jump/i, picture: 'doll-push-up' },
  { eq: BODY, words: /^plank$/i, picture: 'doll-plank' },
  { eq: BODY_OR_OTHER, words: /\b(crunch|crunches|sit-?ups?)\b/i, not: /reverse|gorilla|suspended/i, picture: 'doll-crunch' },
  { eq: BODY, words: /\b(leg raise|leg lift|flutter kicks|bottoms up|reverse crunch)$/i, not: /hanging|side/i, picture: 'doll-leg-raise' },
  { eq: BODY_OR_OTHER, words: /^(bodyweight|weighted|freehand jump) squat$/i, picture: 'doll-squat' },
  { track: ['time'], words: /^(seated|chair leg extended).*(hamstring|calf|stretch$)|^hamstring stretch$|^the straddle$|^toe touchers$/i, not: /overhead/i, picture: 'doll-stretch' },
  // On the feet: jumps, sprints, drills.
  { eq: BODY_OR_OTHER, words: /\b(jump|jumps|leap|bound|hops?|hop-sprint|sprints?|skipping|skip|stride|drill|butt kick|lunge|technique|claw series|quick step|step-up|cone)\b/i, not: /push-up|crossover reverse/i, picture: 'shoe' },
  // Nothing claimed (an ab wheel and a farmer's walk too: no picture is theirs): the floor for a body, the bag for gear.
  { eq: BODY, picture: 'mat' },
  { eq: ['other'], track: ['time'], picture: 'mat' },
  { picture: 'bag' },
]

export interface PictureExercise {
  equipment?: string
  tracking_type?: string
  /** As shown, in the reader's language. */
  name?: string
  /** The English name, sent where `name` is a translation. */
  catalog_name?: string
  is_custom?: boolean
}

const equipmentOf = (equipment: string | undefined) => (equipment ?? '').trim().toLowerCase()

export const isBodyOnly = (equipment: string | undefined): boolean => (BODY as readonly string[]).includes(equipmentOf(equipment))

export function liftPictureOf(e: PictureExercise | undefined): LiftPicture {
  const eq = equipmentOf(e?.equipment)
  const tracking = trackingTypeOf(e)
  const name = e?.is_custom ? '' : (e?.catalog_name || e?.name || '').trim()
  return PICTURE_RULES.find((r) =>
    (!r.eq || r.eq.includes(eq)) && (!r.track || r.track.includes(tracking)) &&
    (!r.words || (!!name && r.words.test(name) && !r.not?.test(name))))!.picture
}
