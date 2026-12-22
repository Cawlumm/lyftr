import { renderHook } from '@testing-library/react-native'
import type { Exercise } from '@lyftr/shared'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))

import { useWorkoutSession } from '../../lib/lyftr'
import { ArrowRight, Play, Plus } from '../ui/icons'
import { useStartWithExercise } from './useStartWithExercise'

const squat = { id: 1, name: 'Squat' } as Exercise
const session = (ids: number[]) => ({ name: 'Legs', started_at: '2026-12-22T10:00:00Z', tz_offset_minutes: 0, exercises: ids.map((exercise_id) => ({ exercise_id, sets: [] })) })
const iconFor = async (s: unknown) => {
  useWorkoutSession.setState({ session: s as never })
  return (await renderHook(() => useStartWithExercise(squat))).result.current.icon
}

it('draws a plus only where something is added: a way back is an arrow', async () => {
  expect(await iconFor(null)).toBe(Play)
  expect(await iconFor(session([2]))).toBe(Plus)
  expect(await iconFor(session([1]))).toBe(ArrowRight)
})
