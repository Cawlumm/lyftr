import { AppState, Platform } from 'react-native'
import { useWorkoutSession } from './lyftr'
import { phoneNotifications } from './notifications'
import { startRestAlarm } from './restAlarm'
import { useRestAlert } from './restAlert'

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('./notifications', () => ({ phoneNotifications: { permission: jest.fn(async () => 'granted'), schedule: jest.fn(async () => {}), cancel: jest.fn(async () => {}), dismiss: jest.fn(async () => {}) } }))

const phone = phoneNotifications as jest.Mocked<typeof phoneNotifications>
const settled = () => new Promise((done) => setImmediate(done))
const rest = (patch: object) => useWorkoutSession.setState(patch)
const end = () => Date.now() + 60_000
let stop: (() => void) | null = null

beforeEach(() => {
  jest.clearAllMocks()
  Platform.OS = 'android'
  AppState.currentState = 'active'
  useRestAlert.setState({ mode: 'vibrate', modeKnown: true })
  useWorkoutSession.setState({ session: { exercises: [] } as never, restEndsAt: null, restPausedRemainingMs: null })
  stop = startRestAlarm()
})
afterEach(() => stop?.())

it('sets it for the instant the rest ends and moves it with +15 s', async () => {
  const at = end()
  rest({ restEndsAt: at })
  rest({ restEndsAt: at + 15_000 })
  await settled()
  expect(phone.schedule.mock.calls.map(([n]) => [n.id, 'at' in n && n.at, n.channel.id])).toEqual([['lyftr.rest-end', at, 'lyftr.rest-vibrate'], ['lyftr.rest-end', at + 15_000, 'lyftr.rest-vibrate']])
})

it.each<[string, () => void]>([
  ['skip', () => rest({ restEndsAt: null })],
  ['pause', () => rest({ restEndsAt: null, restPausedRemainingMs: 30_000 })],
  ['finish or discard', () => rest({ session: null, restEndsAt: null })],
  ['Off', () => useRestAlert.setState({ mode: 'off' })],
])('takes it off on %s', async (_, act) => {
  rest({ restEndsAt: end() })
  await settled()
  jest.clearAllMocks()
  act()
  await settled()
  expect(phone.cancel).toHaveBeenCalledWith('lyftr.rest-end')
  expect(phone.schedule).not.toHaveBeenCalled()
})

it('leaves a late alert to come when the rest runs out with the app away', async () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] })
  rest({ restEndsAt: end() })
  await settled()
  jest.clearAllMocks()
  AppState.currentState = 'background'
  jest.advanceTimersByTime(61_000)
  rest({ restEndsAt: null })
  await settled()
  expect(phone.cancel).not.toHaveBeenCalled()
  jest.useRealTimers()
})

it('takes a late one that has not come yet off when the app is opened', async () => {
  // The alarm under test listens last; the preset mocks AppState.
  const listened = jest.mocked(AppState.addEventListener).mock.calls
  const toState = listened[listened.length - 1][1]
  jest.useFakeTimers({ doNotFake: ['setImmediate'] })
  rest({ restEndsAt: end() })
  AppState.currentState = 'background'
  jest.advanceTimersByTime(61_000)
  rest({ restEndsAt: null })
  await settled()
  jest.clearAllMocks()
  AppState.currentState = 'active'
  toState('active')
  await settled()
  expect(phone.cancel).toHaveBeenCalledWith('lyftr.rest-end')
  expect(phone.dismiss).toHaveBeenCalledWith('lyftr.rest-end')
  expect(phone.schedule).not.toHaveBeenCalled()
  jest.useRealTimers()
})

// An alarm already set stays as it was made: exact alarms allowed mid-rest need it set again.
it('sets a running rest again when the app is back in front', async () => {
  const listened = jest.mocked(AppState.addEventListener).mock.calls
  const toState = listened[listened.length - 1][1]
  rest({ restEndsAt: end() })
  await settled()
  jest.clearAllMocks()
  toState('active')
  await settled()
  expect(phone.schedule).toHaveBeenCalledTimes(1)
})

it('takes a delivered one off when the next rest starts', async () => {
  rest({ restEndsAt: end() })
  await settled()
  jest.clearAllMocks()
  rest({ restEndsAt: end() + 30_000 })
  await settled()
  expect(phone.dismiss).toHaveBeenCalledWith('lyftr.rest-end')
})

it('is not set again when something else in the workout changes', async () => {
  rest({ restEndsAt: end() })
  await settled()
  jest.clearAllMocks()
  rest({ session: { exercises: [] } as never })
  await settled()
  expect(phone.schedule).not.toHaveBeenCalled()
  expect(phone.cancel).not.toHaveBeenCalled()
})

it('uses the channel with sound, and none without the permission', async () => {
  useRestAlert.setState({ mode: 'sound' })
  rest({ restEndsAt: end() })
  await settled()
  expect(phone.schedule.mock.calls[0][0].channel).toMatchObject({ id: 'lyftr.rest-sound', sound: true })
  phone.permission.mockResolvedValueOnce('denied')
  jest.clearAllMocks()
  phone.permission.mockResolvedValueOnce('denied')
  rest({ restEndsAt: end() + 1000 })
  await settled()
  expect(phone.schedule).not.toHaveBeenCalled()
})

it('is nothing on the iPhone, whose alert is native', () => {
  Platform.OS = 'ios'
  expect(startRestAlarm()).toBeNull()
})
