import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { platesFor, type UserSettings } from '@lyftr/shared'
import { liftShapes, type Lift } from './LiftThing'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const plates = { unit: 'lbs' as const, set: platesFor('lbs', {} as UserSettings), settings: {} as UserSettings }
const bench = (weight: number): Lift => ({ best: { weight, reps: 8 } as Lift['best'], of: { name: 'Landmine press', equipment: 'barbell', bodyweight: false, heaviest: weight } as Lift['of'] })

it('draws a bar with its plates, and nothing for a bar with none', () => {
  expect(liftShapes(bench(135), plates, 300)).toBeTruthy()
  expect(liftShapes(bench(45), plates, 300)).toBeNull()
})
