import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { plannedLifts, type ActiveSessionExercise, type UserSettings } from '@lyftr/shared'
import { LiftThing, THING } from './LiftThing'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const show = (over: Partial<Parameters<typeof LiftThing>[0]>) =>
  render(<LiftThing equipment="machine" lbs={100} reps={8} unit="lbs" settings={{} as UserSettings} heaviest={100} {...over} />)
const object = (name: string) => screen.queryByTestId(`lift-object-${name}`, { includeHiddenElements: true })

it.each([
  ['a plank', 'time', 'body-only', 'bodyweight'],
  ['a treadmill run', 'distance_time', 'machine', 'shoe'],
  ['a weighted plank', 'time_weight', 'body-only', 'bodyweight'],
] as const)('draws %s by what its set asks for', async (_, tracking, equipment, drawn) => {
  await show({ tracking, equipment })
  expect(object(drawn)).toBeTruthy()
})

it('draws a lift with reps, and a loaded carry, by its gear', async () => {
  await show({ tracking: 'weight_reps' })
  expect(object('shoe') ?? object('bodyweight')).toBeNull()
  await show({ tracking: 'time_weight', equipment: 'kettlebells' })
  expect(object('kettlebell')).toBeTruthy()
})

it('carries how an exercise is tracked into the plan', () => {
  const run = { exercise_id: 1, exercise: { name: 'Treadmill', equipment: 'machine', tracking_type: 'distance_time' }, sets: [] }
  expect(plannedLifts([run as unknown as ActiveSessionExercise])[0].tracking).toBe('distance_time')
})

it('is laid out at the size it is seen at, not scaled up after', async () => {
  const view = await show({ scale: 3 })
  const drawn = JSON.stringify(view.toJSON())
  expect(drawn).toContain(`"width":${THING.w * 3}`)
  expect(drawn).not.toContain('"scale"')
})
