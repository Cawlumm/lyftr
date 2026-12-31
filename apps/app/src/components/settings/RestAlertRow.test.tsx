import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Platform } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

const mockPhone = { permission: 'undetermined', exact: false }
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('../../lib/notifications', () => ({
  phoneNotifications: {
    permission: jest.fn(async () => mockPhone.permission),
    ask: jest.fn(async () => { mockPhone.permission = 'granted'; return true }),
    exact: jest.fn(async () => mockPhone.exact),
    askExact: jest.fn(async () => {}),
    schedule: jest.fn(async () => {}),
    cancel: jest.fn(async () => {}),
    dismiss: jest.fn(async () => {}),
  },
}))

import { useWorkoutSession } from '../../lib/lyftr'
import { phoneNotifications } from '../../lib/notifications'
import { useRestAlert } from '../../lib/restAlert'
import { storage } from '../../lib/storage'
import { RestAlertRow } from './RestAlertRow'

const phone = jest.mocked(phoneNotifications)
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
const settle = () => act(async () => { await new Promise((next) => setTimeout(next, 0)) })
const show = async () => {
  await render(<SafeAreaProvider initialMetrics={metrics}><RestAlertRow /></SafeAreaProvider>)
  await settle()
}
const press = async (text: string) => { await fireEvent.press(screen.getByText(text)); await settle() }

const LATE = 'Android may deliver it late.'
const ALLOW = 'Allow on-time alerts'
const ASK = 'Alert on time?'
const originalOS = Platform.OS

beforeEach(async () => {
  Platform.OS = 'android'
  jest.clearAllMocks()
  Object.assign(mockPhone, { permission: 'undetermined', exact: false })
  await storage.remove('lyftr_rest_alert_exact_asked')
  await useRestAlert.getState().setOffer('declined')
  await useRestAlert.getState().setMode('vibrate')
  useWorkoutSession.setState({ session: null, restEndsAt: null })
})
afterAll(() => { Platform.OS = originalOS })

it('offers the question while the phone can still put it', async () => {
  await show()
  expect(screen.getByText('Turn on')).toBeTruthy()
  expect(screen.queryByText('Open Settings')).toBeNull()
  expect(screen.queryByText(LATE)).toBeNull()
})

it('leads to Settings once it cannot', async () => {
  mockPhone.permission = 'denied'
  await show()
  expect(screen.getByText('Notifications are off for Lyftr')).toBeTruthy()
  expect(screen.queryByText('Turn on')).toBeNull()
  expect(screen.queryByText(LATE)).toBeNull()
})

it('says it may be late, with the way to allow it, until exact alarms are allowed', async () => {
  mockPhone.permission = 'granted'
  await show()
  expect(screen.getByText(LATE)).toBeTruthy()
  await press(ALLOW)
  expect(phone.askExact).toHaveBeenCalledTimes(1)
})

it('says nothing of the sort once they are, and below Android 12', async () => {
  Object.assign(mockPhone, { permission: 'granted', exact: true })
  await show()
  expect(screen.queryByText(LATE)).toBeNull()
  expect(screen.queryByText(ALLOW)).toBeNull()
})

it('explains after Turn on, opens the page only when agreed, and never explains again', async () => {
  await show()
  await press('Turn on')
  expect(screen.getByText(ASK)).toBeTruthy()
  expect(phone.askExact).not.toHaveBeenCalled()
  // The system's question has been answered: no offer comes after it.
  expect(useRestAlert.getState().offer).toBe('closed')
  await press('Not now')
  expect(phone.askExact).not.toHaveBeenCalled()
  expect(useRestAlert.getState().mode).toBe('vibrate')
  // The sheet slides away before it is gone.
  await act(async () => { await new Promise((next) => setTimeout(next, 900)) })
  await press('Off')
  await press('Vibrate')
  expect(screen.queryByText(ASK)).toBeNull()
})

it('explains when the alert is switched back on with notifications allowed', async () => {
  mockPhone.permission = 'granted'
  await useRestAlert.getState().setMode('off')
  await show()
  await press('With sound')
  expect(screen.getByText(ASK)).toBeTruthy()
})

it('does not explain during a workout, and keeps the question for later', async () => {
  mockPhone.permission = 'granted'
  await useRestAlert.getState().setMode('off')
  useWorkoutSession.setState({ session: { exercises: [] } as never })
  await show()
  await press('Vibrate')
  expect(screen.queryByText(ASK)).toBeNull()
  expect(await storage.get('lyftr_rest_alert_exact_asked')).toBeFalsy()
})
