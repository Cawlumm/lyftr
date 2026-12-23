import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

import { reads } from '../testing/pad'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() }, usePathname: () => '/workouts/active' }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { createElement } from 'react'
import { act, render, screen } from '@testing-library/react-native'
import { GymModeWorkout } from '../components/workouts/GymModeWorkout'
import { useLastSets, useSettingsStore, useWorkoutSession } from './lyftr'
import { newSessionExercise } from './sessionExercise'

it('shows last time in Gym Mode, greys its figures, and drops them once the other is logged', async () => {
  useSettingsStore.setState({ loaded: true, loadFailed: false })
  useLastSets.setState({ last: { 1: { exercise_id: 1, started_at: '2026-03-01T10:00:00Z', sets: [{ reps: 0, weight: 0, duration: 600, distance: 2000 }] } } })
  const run = { id: 1, name: 'Run', tracking_type: 'distance_time', muscle_group: 'legs', secondary_muscles: [], category: 'cardio', equipment: 'none', description: '' }
  useWorkoutSession.getState().startSession('T', [newSessionExercise(run as never)])
  useWorkoutSession.setState({ gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
  await render(createElement(GymModeWorkout))
  expect(screen.getByTestId('last-time')).toHaveTextContent(/Last time 1\.24 mi/)
  expect(reads(screen.getByTestId('gym-number-distance'))).toBe('1.24')
  expect(screen.queryByText(/Target/)).toBeNull()
  await act(async () => useWorkoutSession.getState().updateSet(0, 0, 'duration', 500))
  expect(reads(screen.getByTestId('gym-number-distance'))).not.toBe('1.24')
})
