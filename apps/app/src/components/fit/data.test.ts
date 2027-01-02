import { client } from '../../lib/lyftr'
import { readFit } from './data'
import { useFitStore } from './store'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

beforeEach(() => {
  jest.spyOn(client.programAPI, 'get').mockResolvedValue({ id: 1, days: [] } as never)
  jest.spyOn(client.programAPI, 'rounds').mockResolvedValue({ rounds: [] } as never)
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([])
})

// Fewer days or less time after another place: the place is still asked of the plan, and with no list nothing is there.
it('reads the exercise list for a program whose week was changed to another place', async () => {
  const list = jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([])
  await readFit(1, { weight_unit: 'lbs' }, false)
  expect(list).not.toHaveBeenCalled()
  useFitStore.setState({ programs: { 1: [{ wish: { place: ['dumbbell'] } } as never] } })
  await readFit(1, { weight_unit: 'lbs' }, false)
  expect(list).toHaveBeenCalled()
})
