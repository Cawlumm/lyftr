import type { PictureExercise } from './liftPicture'
import { slugOf } from './howToLines'

// What the catalogue's gear does not say about a load, by catalogue slug. Both lists name what is
// known, so anything left out falls to the careful side: the weight is asked for, and said plainly.
// A person's own exercise is in neither. catalogLoad.test.ts walks the catalogue.

/** Filed under "other", yet the body is the weight: dips, chins, rings, suspended lifts, jumps. */
const BODY_WEIGHT_OTHER = new Set([
  'ab-roller', 'band-assisted-pull-up', 'bench-sprint', 'bodyweight-mid-row', 'box-jump-multiple-response', 'box-skip', 'depth-jump-leap',
  'dips-chest-version', 'drop-push', 'front-box-jump', 'front-cone-hops-or-hurdle-hops', 'gironda-sternum-chins', 'hurdle-hops',
  'incline-push-up-depth-jump', 'inverted-row-with-straps', 'kipping-muscle-up', 'knee-hip-raise-on-parallel-bars', 'lateral-box-jump',
  'lateral-cone-hops', 'linear-depth-jump', 'mixed-grip-chin', 'muscle-up', 'one-arm-chin-up', 'parallel-bar-dip', 'quick-leap', 'ring-dips',
  'rope-climb', 'side-hop-sprint', 'side-to-side-chins', 'side-to-side-box-shuffle', 'single-leg-push-off', 'single-cone-sprint-drill',
  'single-leg-hop-progression', 'single-leg-lateral-hop', 'single-leg-stride-jump', 'stride-jump-crossover', 'suspended-fallout',
  'suspended-push-up', 'suspended-reverse-crunch', 'suspended-row', 'suspended-split-squat',
])

/** A dumbbell in each hand, so the number is one of them. */
const TWO_DUMBBELLS = new Set([
  'alternate-hammer-curl', 'alternate-incline-dumbbell-curl', 'alternating-deltoid-raise', 'arnold-dumbbell-press', 'around-the-worlds',
  'bent-over-dumbbell-rear-delt-raise-with-head-on-bench', 'bent-over-two-dumbbell-row', 'bent-over-two-dumbbell-row-with-palms-in',
  'cross-body-hammer-curl', 'cuban-press', 'decline-dumbbell-bench-press', 'decline-dumbbell-flyes', 'decline-dumbbell-triceps-extension',
  'dumbbell-alternate-bicep-curl', 'dumbbell-bench-press', 'dumbbell-bench-press-with-neutral-grip', 'dumbbell-bicep-curl', 'dumbbell-clean',
  'dumbbell-floor-press', 'dumbbell-flyes', 'dumbbell-incline-row', 'dumbbell-incline-shoulder-raise', 'dumbbell-lunges',
  'dumbbell-lying-rear-lateral-raise', 'dumbbell-raise', 'dumbbell-rear-lunge', 'dumbbell-scaption', 'dumbbell-shoulder-press', 'dumbbell-shrug',
  'dumbbell-squat', 'dumbbell-squat-to-a-bench', 'dumbbell-step-ups', 'flexor-incline-dumbbell-curls', 'front-dumbbell-raise',
  'front-incline-dumbbell-raise', 'front-two-dumbbell-raise', 'hammer-curls', 'hammer-grip-incline-db-bench-press',
  'incline-dumbbell-bench-with-palms-facing-in', 'incline-dumbbell-curl', 'incline-dumbbell-flyes', 'incline-dumbbell-flyes-with-a-twist',
  'incline-dumbbell-press', 'incline-hammer-curls', 'incline-inner-biceps-curl', 'lying-dumbbell-tricep-extension', 'lying-rear-delt-raise',
  'lying-supine-dumbbell-curl', 'middle-back-shrug', 'palms-down-dumbbell-wrist-curl-over-a-bench', 'palms-up-dumbbell-wrist-curl-over-a-bench',
  'power-partials', 'reverse-flyes', 'reverse-flyes-with-external-rotation', 'seated-bent-over-rear-delt-raise',
  'seated-bent-over-two-arm-dumbbell-triceps-extension', 'seated-dumbbell-curl', 'seated-dumbbell-inner-biceps-curl',
  'seated-dumbbell-palms-down-wrist-curl', 'seated-dumbbell-palms-up-wrist-curl', 'seated-dumbbell-press', 'seated-side-lateral-raise',
  'see-saw-press-alternating-side-press', 'side-lateral-raise', 'side-laterals-to-front-raise', 'spell-caster', 'split-squat-with-dumbbells',
  'standing-alternating-dumbbell-press', 'standing-bent-over-two-arm-dumbbell-triceps-extension', 'standing-dumbbell-calf-raise',
  'standing-dumbbell-press', 'standing-dumbbell-reverse-curl', 'standing-dumbbell-straight-arm-front-delt-raise-above-head',
  'standing-dumbbell-upright-row', 'standing-inner-biceps-curl', 'standing-palms-in-dumbbell-press', 'stiff-legged-dumbbell-deadlift', 'tate-press',
  'two-arm-dumbbell-preacher-curl', 'zottman-curl', 'zottman-preacher-curl',
])

type Loaded = Pick<PictureExercise, 'equipment' | 'name' | 'catalog_name' | 'is_custom'>

const listed = (list: ReadonlySet<string>, equipment: string, e?: Loaded | null): boolean =>
  !!e && e.equipment === equipment && !e.is_custom && list.has(slugOf(e.catalog_name || e.name || ''))

export const isBodyWeightOther = (exercise?: Loaded | null): boolean => listed(BODY_WEIGHT_OTHER, 'other', exercise)

export const holdsTwoDumbbells = (exercise?: Loaded | null): boolean => listed(TWO_DUMBBELLS, 'dumbbell', exercise)
