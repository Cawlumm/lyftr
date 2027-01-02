// The reminder's switch shows on only once the phone allows it.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
let mockPermission = 'undetermined'
jest.mock('../../lib/notificationPermission', () => ({ useNotificationPermission: () => ({ permission: mockPermission, refresh: () => {} }) }))

jest.mock('../../lib/notifications', () => ({ phoneNotifications: { supported: () => true, permission: jest.fn(), ask: jest.fn(async () => true) } }))

import { ReminderControls } from './Remind'
import { useGoalStore } from './store'

const state = () => screen.getByRole('switch').props.accessibilityState?.checked ?? screen.getByRole('switch').props.value

beforeEach(() => { useGoalStore.setState({ remind: true }) })

it.each([['undetermined', false], ['denied', false], ['granted', true]] as const)('with the permission %s the switch is %s', async (permission, on) => {
  mockPermission = permission
  await render(<ReminderControls />)
  expect(state()).toBe(on)
  expect(screen.queryByText('Turn on') !== null).toBe(permission === 'undetermined')
})

it('counts from the yes, not from when it was first wanted', async () => {
  mockPermission = 'undetermined'
  useGoalStore.setState({ remindSince: { day: '2026-01-01', time: '07:00' } })
  await render(<ReminderControls />)
  await fireEvent.press(screen.getByText('Turn on'))
  await waitFor(() => expect(useGoalStore.getState().remindSince!.day).not.toBe('2026-01-01'))
})
