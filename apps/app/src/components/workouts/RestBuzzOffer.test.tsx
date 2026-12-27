import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

const mockPhone = { supported: true, permission: 'undetermined' as 'undetermined' | 'granted' | 'denied', asked: 0 }
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('../../../modules/workout-activity', () => ({
  WorkoutActivity: {
    isSupported: () => mockPhone.supported,
    alertPermission: async () => mockPhone.permission,
    askAlertPermission: async () => { mockPhone.asked += 1; mockPhone.permission = 'granted'; return true },
  },
}))

import { useWorkoutSession } from '../../lib/lyftr'
import { useRestAlert } from '../../lib/restAlert'
import { RestBuzzOffer } from './RestBuzzOffer'

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
const show = async () => await render(<SafeAreaProvider initialMetrics={metrics}><RestBuzzOffer /></SafeAreaProvider>)
const settle = () => act(async () => { await new Promise((next) => setTimeout(next, 0)) })
const startRest = () => act(async () => { useWorkoutSession.setState({ restId: 'r1', restEndsAt: Date.now() + 60_000 }) })
const endRest = () => act(async () => { useWorkoutSession.setState({ restId: null, restEndsAt: null }) })

beforeEach(async () => {
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
  mockPhone.supported = true
  mockPhone.permission = 'undetermined'
  mockPhone.asked = 0
  await endRest()
  await useRestAlert.getState().setOffer('none')
  useRestAlert.setState({ isHydrated: true, modeKnown: true, mode: 'vibrate' })
})

describe('the offer of the buzz at the first rest', () => {
  it('shows nothing until a rest runs, then offers once and never again', async () => {
    await show()
    await settle()
    expect(screen.queryByText('Turn on')).toBeNull()
    await startRest()
    await settle()
    expect(screen.getByText('Feel a buzz when your rest is over')).toBeTruthy()
    // Counted as made the moment it shows.
    expect(useRestAlert.getState().offer).toBe('closed')
    await fireEvent.press(screen.getByText('Not now'))
    expect(mockPhone.asked).toBe(0)
    await endRest()
    await startRest()
    await settle()
    // Still counted as made: nothing opens it again.
    expect(useRestAlert.getState().offer).toBe('closed')
    expect(mockPhone.asked).toBe(0)
  })

  it('puts the system question only for "Turn on"', async () => {
    await show()
    await settle()
    await startRest()
    await settle()
    await fireEvent.press(screen.getByText('Turn on'))
    await settle()
    expect(mockPhone.asked).toBe(1)
  })

  it('comes once more after "Not now" at the end of setup', async () => {
    await useRestAlert.getState().setOffer('declined')
    await show()
    await settle()
    await startRest()
    await settle()
    expect(screen.getByText('Turn on')).toBeTruthy()
  })

  it('stays away when the system was already answered, the offers are over, or there is no alert', async () => {
    for (const arrange of [
      () => { mockPhone.permission = 'granted' },
      () => { mockPhone.permission = 'denied' },
      () => useRestAlert.getState().setOffer('closed'),
      () => { mockPhone.supported = false },
      () => useRestAlert.getState().setMode('off'),
      // The phone could not say how far the offers went.
      () => { useRestAlert.setState({ offerKnown: false }) },
    ]) {
      mockPhone.supported = true
      mockPhone.permission = 'undetermined'
      await useRestAlert.getState().setOffer('none')
      await useRestAlert.getState().setMode('vibrate')
      await arrange()
      await endRest()
      await show()
      await startRest()
      await settle()
      expect(screen.queryByText('Turn on')).toBeNull()
      await screen.unmount()
    }
  })
})
