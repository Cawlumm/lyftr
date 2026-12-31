import { Platform, Text } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router, Stack } from 'expo-router'
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import TabsLayout from '../../app/(tabs)/_layout'
import WorkoutsLayout from '../../app/(tabs)/workouts/_layout'
import { useWorkoutSession } from '../lib/lyftr'
import { useRestAlertTap } from '../lib/useRestAlertTap'

// A tap on Android's rest alert, through the real tabs: what the library hands over, and where the
// app stands after it.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
const mockTaps = { last: null as unknown, hear: null as ((tap: unknown) => void) | null }
jest.mock('expo-notifications', () => ({
  setNotificationHandler: () => {},
  addNotificationResponseReceivedListener: (hear: (tap: unknown) => void) => { mockTaps.hear = hear; return { remove: () => { mockTaps.hear = null } } },
  getLastNotificationResponse: () => mockTaps.last,
  clearLastNotificationResponse: () => { mockTaps.last = null },
}))

let shown = 1000
const tap = (opens: unknown = '/workouts/active') => ({ notification: { date: shown++, request: { identifier: 'lyftr.rest-end', content: { data: { opens } } } } })
const other = (name: string) => ({ [`(tabs)/${name}/index`]: () => <Text>{name}</Text> })
const Layer = () => { useRestAlertTap(); return null }
const routes = {
  _layout: () => <><Stack screenOptions={{ headerShown: false }} /><Layer /></>,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': () => <Text>HOME</Text>,
  ...other('programs'), ...other('nutrition'), ...other('progress'), ...other('weight'), ...other('settings'),
  '(tabs)/workouts/_layout': WorkoutsLayout,
  '(tabs)/workouts/index': () => <Text>LIST</Text>,
  '(tabs)/workouts/active': () => <Text>ACTIVE</Text>,
}
const os = Platform.OS
const start = () => useWorkoutSession.getState().startSession('Full body A', [])

beforeEach(async () => {
  Platform.OS = 'android'
  mockTaps.last = null
  await AsyncStorage.clear()
  useWorkoutSession.setState({ session: null, isHydrated: true })
})
afterEach(async () => {
  Platform.OS = os
  await act(async () => { useWorkoutSession.getState().cancelSession() })
})

it('opens the running workout from another tab, and Back returns there', async () => {
  start()
  await renderRouter(routes, { initialUrl: '/' })
  await act(async () => router.navigate('/nutrition'))
  await act(async () => mockTaps.hear!(tap()))
  expect(screen).toHavePathname('/workouts/active')
  await act(async () => router.back())
  expect(screen).toHavePathname('/nutrition')
})

it('opens it from a closed app, once the workout is read from the phone', async () => {
  start()
  const { session } = useWorkoutSession.getState()
  useWorkoutSession.setState({ session: null, isHydrated: false })
  mockTaps.last = tap()
  await renderRouter(routes, { initialUrl: '/' })
  expect(screen).toHavePathname('/')
  await act(async () => useWorkoutSession.setState({ session, isHydrated: true }))
  await waitFor(() => expect(screen).toHavePathname('/workouts/active'))
  expect(mockTaps.last).toBeNull()
})

it('follows one tap once, also when the library says it twice', async () => {
  start()
  const one = tap()
  mockTaps.last = one
  await renderRouter(routes, { initialUrl: '/' })
  await waitFor(() => expect(screen).toHavePathname('/workouts/active'))
  await act(async () => router.navigate('/nutrition'))
  await act(async () => mockTaps.hear!(one))
  expect(screen).toHavePathname('/nutrition')
  await act(async () => mockTaps.hear!(tap()))
  expect(screen).toHavePathname('/workouts/active')
})

it('only opens the app when no workout runs any more, or the notification asks for something else', async () => {
  await renderRouter(routes, { initialUrl: '/nutrition' })
  await act(async () => mockTaps.hear!(tap()))
  expect(screen).toHavePathname('/nutrition')
  await act(async () => start())
  await act(async () => mockTaps.hear!(tap('/settings')))
  await act(async () => mockTaps.hear!(tap(null)))
  expect(screen).toHavePathname('/nutrition')
})
