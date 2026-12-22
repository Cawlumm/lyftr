import { Pressable, Text } from 'react-native'
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import { router, Stack } from 'expo-router'
import type { ActiveSession } from '@lyftr/shared'
import TabsLayout from '../../app/(tabs)/_layout'
import WorkoutsLayout from '../../app/(tabs)/workouts/_layout'
import ActiveWorkout from '../../app/(tabs)/workouts/active'
import { client, useSettingsStore, useTrainingHistory, useWorkoutSession } from '../lib/lyftr'
import { useFirstFinish, type FirstFinish } from '../lib/firstFinish'
import { leaveFinishedWorkout } from '../lib/leaveFinishedWorkout'

// The real running-workout screen in the app's real tabs: what the Workouts tab holds once the
// workout is over, however it ended.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

const other = (name: string) => ({ [`(tabs)/${name}/index`]: () => <Text>{name}</Text> })
const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': () => <Text>HOME</Text>,
  ...other('programs'), ...other('nutrition'), ...other('weight'), ...other('settings'),
  '(tabs)/workouts/_layout': WorkoutsLayout,
  '(tabs)/workouts/index': () => <Text>LIST</Text>,
  '(tabs)/workouts/active': ActiveWorkout,
  // The Start page's own way out of a running workout.
  '(tabs)/workouts/start': () => <Pressable onPress={() => useWorkoutSession.getState().cancelSession()}><Text>DISCARD</Text></Pressable>,
  'workout-done': () => <Text>WORKOUT DONE</Text>,
}

const start = () => useWorkoutSession.getState().startSession('Full body A', [])
beforeEach(() => {
  jest.spyOn(client.userAPI, 'getSettings').mockResolvedValue({} as never)
  useSettingsStore.setState({ loaded: true, loadFailed: false } as never)
  useTrainingHistory.setState({ finished: 5 } as never)
  useFirstFinish.getState().clear()
  start()
})
afterEach(async () => { await act(async () => { useWorkoutSession.getState().cancelSession(); useFirstFinish.getState().clear() }) })

it('discarding from the Start page stays on the Start page', async () => {
  await renderRouter(routes, { initialUrl: '/workouts' })
  await act(async () => router.push('/workouts/active'))
  await act(async () => router.push('/workouts/start'))
  await fireEvent.press(await screen.findByText('DISCARD'))
  await act(async () => {})
  expect(useWorkoutSession.getState().session as ActiveSession | null).toBeNull()
  expect(screen).toHavePathname('/workouts/start')
})

it('a first finish opens its screen straight over the workout, and leaves the list under it', async () => {
  await renderRouter(routes, { initialUrl: '/workouts' })
  await act(async () => router.push('/workouts/active'))
  await act(async () => {
    useWorkoutSession.getState().cancelSession()
    useFirstFinish.getState().set({ recap: {}, day: '2026-12-21' } as unknown as FirstFinish)
    leaveFinishedWorkout()
  })
  await waitFor(() => expect(screen.getByText('WORKOUT DONE')).toBeTruthy())
  expect(screen).toHavePathname('/workout-done')
  await act(async () => router.dismissTo('/'))
  await act(async () => router.navigate('/workouts'))
  expect(screen).toHavePathname('/workouts')
  expect(screen.getByText('LIST')).toBeTruthy()
})
