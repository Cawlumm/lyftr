import { Platform } from 'react-native'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
let mockExact: boolean | null = null
const mockAsk = jest.fn(async () => { mockExact = true })
jest.mock('../../lib/notifications', () => ({ phoneNotifications: { permission: async () => 'granted', exact: async () => mockExact, askExact: () => mockAsk() } }))

import { useRestAlert } from '../../lib/restAlert'
import { RestAlertRow } from './RestAlertRow'

const LATE = 'Android may deliver it late.'
const ON_TIME = /^To get it on time/
const os = Platform.OS
beforeEach(() => {
  Platform.OS = 'android'
  useRestAlert.setState({ mode: 'vibrate', chosen: true, modeKnown: true })
})
afterAll(() => { Platform.OS = os })

it('offers the exact moment where the build may ask for it, and says no more of late once it is allowed', async () => {
  mockExact = false
  await render(<RestAlertRow />)
  await waitFor(() => expect(screen.getByText(ON_TIME)).toBeTruthy())
  expect(screen.getByText(LATE)).toBeTruthy()
  await fireEvent.press(screen.getByText('Open Settings'))
  await waitFor(() => expect(screen.queryByText(LATE)).toBeNull())
  expect(screen.queryByText(ON_TIME)).toBeNull()
})

it('says only that it may be late where the build cannot ask', async () => {
  mockExact = null
  await render(<RestAlertRow />)
  expect(await screen.findByText(LATE)).toBeTruthy()
  expect(screen.queryByText(ON_TIME)).toBeNull()
})
