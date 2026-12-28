import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

let mockOnPhone = false
jest.mock('../../lib/onPhone', () => ({ ...jest.requireActual('../../lib/onPhone'), useOnPhone: () => mockOnPhone }))

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
}))
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native')
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: View,
  }
})

import { i18n } from '@lyftr/shared'
import { useSettingsStore } from '../../lib/lyftr'
import { DeveloperSettingsGroup } from './DeveloperSettingsGroup'
import SettingsScreen from '../../../app/(tabs)/settings/index'

function loadWith(dev: boolean) {
  const g = globalThis as { __DEV__?: boolean }
  const prev = g.__DEV__
  g.__DEV__ = dev
  try {
    let mod: typeof import('./developerSettings') | undefined
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    jest.isolateModules(() => { mod = require('./developerSettings') })
    return mod!.DeveloperSettings
  } finally {
    g.__DEV__ = prev
  }
}

beforeEach(() => useSettingsStore.getState().reset())

describe('developer settings group', () => {
  it('is statically absent when __DEV__ is false', () => {
    expect(loadWith(false)).toBeNull()
  })

  it('shows on the Settings screen in dev, and the row sets the replay flag', async () => {
    useSettingsStore.setState({ loaded: true, loadFailed: false, fetch: jest.fn().mockResolvedValue(undefined) })
    await render(<SettingsScreen />)
    expect(screen.getByText('Developer')).toBeTruthy()
    expect(useSettingsStore.getState().debugReplayOnboarding).toBe(false)
    fireEvent.press(screen.getByText('Replay onboarding'))
    expect(useSettingsStore.getState().debugReplayOnboarding).toBe(true)
  })
})

it('speaks of no account on the phone, in both languages', async () => {
  mockOnPhone = true
  for (const language of ['en', 'es']) {
    await i18n.changeLanguage(language)
    const view = await render(<DeveloperSettingsGroup />)
    expect(screen.getByText(i18n.t('settings.phone.replayDetail'))).toBeTruthy()
    expect(screen.queryByText(/new-account|cuenta nueva/)).toBeNull()
    await view.unmount()
  }
  mockOnPhone = false
  await i18n.changeLanguage('en')
})
