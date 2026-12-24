import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { plannedLifts, type ActiveSessionExercise, type LiftPicture, type UserSettings } from '@lyftr/shared'
import { StyleSheet } from 'react-native'
import { LiftThing, THING } from './LiftThing'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const show = (picture: LiftPicture, over: Partial<Parameters<typeof LiftThing>[0]> = {}) =>
  render(<LiftThing picture={picture} lbs={100} unit="lbs" settings={{} as UserSettings} heaviest={100} {...over} />)
const hidden = { includeHiddenElements: true }
const box = (picture: LiftPicture) => StyleSheet.flatten(screen.getByTestId(`lift-${picture}`, hidden).props.style)

it('carries what an exercise is drawn as into the plan', () => {
  const plan = (name: string, equipment: string, tracking_type?: string) =>
    plannedLifts([{ exercise_id: 1, exercise: { name, equipment, tracking_type }, sets: [] } as unknown as ActiveSessionExercise])[0].picture
  expect([plan('Treadmill', 'machine', 'distance_time'), plan('Plank', 'body-only', 'time'), plan('Leg Press', 'machine')])
    .toEqual(['shoe', 'doll-plank', 'legs'])
})

it('gives a tall pose more height in a row, and the same column as a bar', async () => {
  await show('doll-dip', { start: true })
  expect(box('doll-dip')).toMatchObject({ width: THING.w, height: THING.h * 1.25 })
  await show('bar', { start: true })
  expect(box('bar')).toMatchObject({ width: THING.w, height: THING.h })
})

it('keeps the height of its room outside a row', async () => {
  await show('doll-dip')
  expect(box('doll-dip')).toMatchObject({ height: THING.h })
})

it('is laid out at the size it is seen at, not scaled up after', async () => {
  const view = await show('press', { scale: 3 })
  const drawn = JSON.stringify(view.toJSON())
  expect(drawn).toContain(`"width":${THING.w * 3}`)
  expect(drawn).not.toContain('"scale"')
})
