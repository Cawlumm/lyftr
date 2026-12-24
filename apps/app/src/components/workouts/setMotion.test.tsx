import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { ActiveSessionExercise } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { setHaptic } from './setMotion'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

type Sets = ActiveSessionExercise['sets']
const sets = (done: number, total: number, warmups = 0) =>
  [...Array(warmups).fill({ is_warmup: true, completed: true }), ...Array.from({ length: total }, (_, i) => ({ completed: i < done }))] as unknown as Sets

it('a set is a firm tap, the last one of an exercise a success', () => {
  const commit = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
  const success = jest.spyOn(haptic, 'success').mockImplementation(() => {})
  setHaptic(sets(1, 3))
  expect(commit).toHaveBeenCalledTimes(1)
  setHaptic(sets(3, 3, 1))
  expect(success).toHaveBeenCalledTimes(1)
  expect(commit).toHaveBeenCalledTimes(1)
})
