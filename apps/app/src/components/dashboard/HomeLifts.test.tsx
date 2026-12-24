import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'
import type { ExerciseBests } from '@lyftr/shared'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { useBests } from '../../lib/lyftr'
import { HomeLifts } from './HomeLifts'

// 100 kg now against 95 kg four weeks ago, kept in pounds.
const lbs = (kg: number) => kg * 2.2046226218

it('says each lift\'s gain in the person\'s unit and opens the exercise', async () => {
  const best = (kg: number) => ({ weight: lbs(kg), reps: 5, workout_id: 1, date: '2026-12-01' })
  useBests.setState({
    sync: async () => {},
    bests: [{ exercise_id: 7, name: 'Bench Press', equipment: 'barbell', bodyweight: false, best_set: best(100), heaviest: lbs(100), now: best(100), ago_4: best(95), sets_4: 9, sets_12: 9, sets_52: 9 }] as unknown as ExerciseBests[],
  })
  await render(<HomeLifts unit="kg" />)
  expect(screen.getByText('+5 kg')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: /Bench Press/ }))
  expect(router.push).toHaveBeenCalledWith('/workouts/exercise/7')
})
