import { Platform } from 'react-native'

jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.reject(new Error('no motor'))),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
}))

import * as Haptics from 'expo-haptics'
import { haptic } from './haptics'

describe('haptic', () => {
  const original = Platform.OS
  afterEach(() => {
    Platform.OS = original
    jest.clearAllMocks()
  })

  it('maps each moment to its expo-haptics call', () => {
    Platform.OS = 'ios'
    haptic.select()
    haptic.tap()
    haptic.commit()
    haptic.success()
    haptic.warning()
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1)
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light')
    expect(Haptics.impactAsync).toHaveBeenCalledWith('medium')
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success')
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning')
  })

  it('swallows a rejected call', async () => {
    Platform.OS = 'ios'
    expect(() => haptic.tap()).not.toThrow()
    await new Promise((r) => setImmediate(r))
  })

  it('does nothing on web', () => {
    Platform.OS = 'web'
    haptic.select()
    haptic.commit()
    expect(Haptics.selectionAsync).not.toHaveBeenCalled()
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
  })
})
