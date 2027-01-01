import { BENCH, canDo, DIP_BARS, PULL_UP_BAR, RACK } from './gear'
import { realCatalog } from './fixtures'

const catalog = realCatalog()
const of = (name: string) => {
  const found = catalog.find((e) => e.name.toLowerCase() === name.toLowerCase())
  if (!found) throw new Error(`not in the list: ${name}`)
  return found
}
/** Everything the exercise's own equipment asks, and nothing else in the room. */
const alone = (name: string) => canDo(of(name), undefined, [of(name).equipment])
const withThing = (name: string, thing: string) => canDo(of(name), undefined, [of(name).equipment, thing])

it.each([
  'Machine Bench Press', 'Leverage Incline Chest Press', 'Leverage Decline Chest Press', 'Machine Preacher Curls',
  'Seated Calf Raise', 'Seated Leg Curl', 'Dip Machine', 'Seated Cable Rows', 'Seated One-arm Cable Pulley Rows',
  'Kettlebell Seated Press', 'Seated Hamstring', 'Seated Glute', 'Chin To Chest Stretch',
  'Barbell Deadlift', 'Bent Over Barbell Row', 'Standing Military Press', 'Barbell Hack Squat', 'Zercher Squats',
])('%s takes nothing but its own equipment', (name) => {
  expect(alone(name)).toBe(true)
})

it.each([
  'Smith Machine Bench Press', 'Seated Dumbbell Press', 'Incline Cable Flye', 'Dumbbell Flyes', 'Lying Triceps Press',
  'Lying Close-Grip Barbell Triceps Press To Chin', 'Barbell Hip Thrust', 'Bent-Arm Dumbbell Pullover', 'Dumbbell Step Ups',
  'Incline Push-Up', 'Bench Dips',
])('%s also takes a bench', (name) => {
  expect(alone(name)).toBe(false)
  expect(withThing(name, BENCH)).toBe(true)
})

it.each([
  ['Pullups', PULL_UP_BAR], ['Chin-Up', PULL_UP_BAR], ['Inverted Row', PULL_UP_BAR], ['Gorilla Chin/Crunch', PULL_UP_BAR],
  ['Dips - Triceps Version', DIP_BARS],
])('%s also takes %s', (name, thing) => {
  expect(alone(name)).toBe(false)
  expect(withThing(name, thing)).toBe(true)
})

it.each(['Barbell Squat', 'Barbell Bench Press - Medium Grip', 'Good Morning', 'Barbell Lunge', 'Seated Barbell Military Press', 'Hanging Bar Good Morning', 'Jerk Dip Squat', 'Box Squat'])(
  '%s takes a rack for its bar', (name) => {
    expect(canDo(of(name), undefined, [of(name).equipment, BENCH])).toBe(false)
    expect(canDo(of(name), undefined, [of(name).equipment, BENCH, RACK])).toBe(true)
  })

it('keeps a floor press off the bench list', () => {
  expect(alone('Dumbbell Floor Press')).toBe(true)
})
