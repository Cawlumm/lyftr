import { liftPictureOf, type LiftPicture, type PictureExercise } from './liftPicture'
import { bestPicture } from './training'

// Catalogue names with their equipment, as the snapshot has them.
const KNOWN: [string, string, LiftPicture, string?][] = [
  ['Barbell Bench Press - Medium Grip', 'barbell', 'bar'],
  ['Barbell Squat', 'barbell', 'bar'],
  ['Barbell Deadlift', 'barbell', 'bar'],
  ['EZ-Bar Curl', 'e-z-curl-bar', 'bar'],
  ['Smith Machine Squat', 'machine', 'bar'],
  ['Trap Bar Deadlift', 'other', 'bar'],
  ['Axle Deadlift', 'other', 'bar'],
  ['Dumbbell Bench Press', 'dumbbell', 'dumbbells'],
  ['Side Lateral Raise', 'dumbbell', 'dumbbells'],
  ['Wide-Grip Lat Pulldown', 'cable', 'cable-bar'],
  ['Straight-Arm Pulldown', 'cable', 'cable-grip'],
  ['Seated Cable Rows', 'cable', 'cable-grip'],
  ['Triceps Pushdown', 'cable', 'cable-grip'],
  ['Face Pull', 'cable', 'cable-grip'],
  ['Leg Press', 'machine', 'legs'],
  ['Hack Squat', 'machine', 'legs'],
  ['Leg Extensions', 'machine', 'press'],
  ['Lying Leg Curls', 'machine', 'press'],
  ['Butterfly', 'machine', 'press'],
  ['Pullups', 'body-only', 'doll-pull-up'],
  ['Chin-Up', 'body-only', 'doll-pull-up'],
  ['Dips - Triceps Version', 'body-only', 'doll-dip'],
  ['Bench Dips', 'body-only', 'mat'],
  ['Pushups', 'body-only', 'doll-push-up'],
  ['Handstand Push-Ups', 'body-only', 'mat'],
  ['Plank', 'body-only', 'doll-plank', 'time'],
  ['Side Bridge', 'body-only', 'mat'],
  ['Crunches', 'body-only', 'doll-crunch'],
  ['Hanging Leg Raise', 'body-only', 'doll-hang'],
  ['Flutter Kicks', 'body-only', 'doll-leg-raise'],
  ['Bodyweight Squat', 'body-only', 'doll-squat'],
  ['Seated Floor Hamstring Stretch', 'body-only', 'doll-stretch', 'time'],
  ["Child's Pose", 'body-only', 'mat', 'time'],
  ['One-Arm Kettlebell Swings', 'kettlebells', 'kettlebell'],
  ['Goblet Squat', 'kettlebells', 'kettlebell'],
  ['Band Pull Apart', 'bands', 'band'],
  ['Front Box Jump', 'other', 'box'],
  ['Running, Treadmill', 'machine', 'shoe', 'distance_time'],
  ['Ring Dips', 'other', 'rings'],
  ['Svend Press', 'other', 'plate'],
  ["Farmer's Walk", 'other', 'bag'],
  ['Ab Roller', 'other', 'bag'],
  ['Bodyweight Walking Lunge', 'body-only', 'shoe'],
]

// A short row is filled, or Jest hands the test `done` in the missing place.
it.each(KNOWN.map(([n, e, p, type = 'weight_reps']) => [n, e, p, type] as const))('draws %s (%s) as %s', (name, equipment, picture, tracking_type) => {
  expect(liftPictureOf({ name, equipment, tracking_type })).toBe(picture)
})

// A person's own exercise, whatever it is called: the gear and nothing more.
it.each<[string, LiftPicture]>([
  ['barbell', 'bar'], ['e-z-curl-bar', 'bar'], ['dumbbell', 'dumbbells'], ['cable', 'cable-grip'], ['machine', 'press'],
  ['kettlebells', 'kettlebell'], ['bands', 'band'], ['medicine-ball', 'ball'], ['exercise-ball', 'ball-big'], ['foam-roll', 'roller'],
  ['body-only', 'mat'], ['other', 'bag'], ['', 'bag'],
])('draws an own exercise with %p by its gear', (equipment, picture) => {
  for (const name of ['Smith Pull-up Plank Pulldown', 'Box Jump']) {
    expect(liftPictureOf({ name, equipment, is_custom: true })).toBe(picture)
  }
})

it('reads the catalogue name, not the translation shown', () => {
  const spanish: PictureExercise = { name: 'Dominadas', catalog_name: 'Pullups', equipment: 'body-only' }
  expect(liftPictureOf(spanish)).toBe('doll-pull-up')
  // A server that sends no catalogue name: nothing is claimed.
  expect(liftPictureOf({ ...spanish, catalog_name: undefined })).toBe('mat')
})

it('leaves out a bar or dumbbells with no weight noted, not a stack', () => {
  const best = (equipment: string) => bestPicture({ equipment, bodyweight: true, heaviest: 0 })
  expect([best('barbell'), best('dumbbell'), best('machine'), best('cable'), best('body-only')]).toEqual([null, null, 'press', 'cable-grip', 'mat'])
})
