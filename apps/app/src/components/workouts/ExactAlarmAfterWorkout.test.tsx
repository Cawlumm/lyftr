import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Platform } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('../../lib/notifications', () => ({ phoneNotifications: { permission: jest.fn(async () => 'granted'), exact: jest.fn(async () => false), askExact: jest.fn(async () => {}) } }))

import { useFinished, type Finished } from '../../lib/finished'
import { useWorkoutSession } from '../../lib/lyftr'
import { phoneNotifications } from '../../lib/notifications'
import { useRestAlert } from '../../lib/restAlert'
import { ExactAlarmAfterWorkout } from './ExactAlarmAfterWorkout'

const phone = phoneNotifications as jest.Mocked<typeof phoneNotifications>
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
const os = Platform.OS
const settle = () => act(async () => { await new Promise((next) => setTimeout(next, 0)) })
const start = () => act(async () => { useWorkoutSession.getState().startSession('Day', []) })
const finish = () => act(async () => { useFinished.getState().set({} as Finished); useWorkoutSession.getState().cancelSession() })
const leave = async () => { await act(async () => useFinished.getState().clear()); await settle() }
const show = () => render(<SafeAreaProvider initialMetrics={metrics}><ExactAlarmAfterWorkout /></SafeAreaProvider>)
const sheet = () => screen.queryByText('Alert on time?')

beforeEach(async () => {
  Platform.OS = 'android'
  await mockAsyncStorage.clear()
  phone.permission.mockResolvedValue('granted')
  phone.exact.mockResolvedValue(false)
  phone.askExact.mockClear()
  useRestAlert.setState({ mode: 'vibrate', modeKnown: true })
  await show()
})
afterEach(async () => {
  Platform.OS = os
  await act(async () => { useFinished.getState().clear(); useWorkoutSession.getState().cancelSession() })
})

it('comes when the finish page is left, not during the workout nor on that page', async () => {
  await start()
  await settle()
  expect(sheet()).toBeNull()
  await finish()
  await settle()
  expect(sheet()).toBeNull()
  await leave()
  expect(sheet()).toBeTruthy()
  await fireEvent.press(screen.getByText('Allow on-time alerts'))
  expect(phone.askExact).toHaveBeenCalledTimes(1)
})

it('does not come again after "Not now"', async () => {
  await start()
  await finish()
  await leave()
  await fireEvent.press(screen.getByText('Not now'))
  await settle()
  // Mounted anew, so the sheet that is still leaving is not taken for a second one.
  await screen.unmount()
  await show()
  await start()
  await finish()
  await leave()
  expect(sheet()).toBeNull()
  expect(phone.askExact).not.toHaveBeenCalled()
})

it.each<[string, () => void]>([
  ['notifications were not allowed', () => phone.permission.mockResolvedValue('denied')],
  ['alarms are exact already', () => phone.exact.mockResolvedValue(true)],
  ['the alert is off', () => useRestAlert.setState({ mode: 'off' })],
])('stays away when %s, and is not counted as asked', async (_, arrange) => {
  arrange()
  await start()
  await finish()
  await leave()
  expect(sheet()).toBeNull()
  expect(await mockAsyncStorage.getItem('lyftr_rest_alert_exact_asked')).toBeNull()
})

it('waits for the next one when another workout starts while the phone answers', async () => {
  await start()
  await finish()
  let answer = (_: boolean) => {}
  phone.exact.mockReturnValueOnce(new Promise((done) => { answer = done }))
  await leave()
  await start()
  await act(async () => answer(false))
  await settle()
  expect(sheet()).toBeNull()
  await finish()
  await leave()
  expect(sheet()).toBeTruthy()
})
