import { Linking, Platform } from 'react-native'
import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import en from '../../../../../packages/shared/src/i18n/locales/en.json'
import es from '../../../../../packages/shared/src/i18n/locales/es.json'
import { CREDITS, OFF_TERMS_URL } from './credits'
import { CreditsScreen } from './CreditsScreen'

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

it('every credit has a title in every language, and words or a notice', () => {
  for (const locale of [en, es]) {
    const words = locale.settings.credits as unknown as Record<string, { title?: string; text?: string }>
    expect(Object.keys(words).sort()).toEqual(['title', ...CREDITS.map((c) => c.id)].sort())
    for (const c of CREDITS) expect([words[c.id].title, c.notice ?? words[c.id].text].every(Boolean)).toBe(true)
  }
})

it('names Open Food Facts with its licences, and each name is a way there', async () => {
  await i18n.changeLanguage('en')
  const open = jest.spyOn(Linking, 'openURL').mockImplementation(async () => {})
  await render(<CreditsScreen />)
  expect(screen.getByText(/Open Database License/)).toBeTruthy()
  expect(screen.getByText(/Attribution-ShareAlike/)).toBeTruthy()
  await fireEvent.press(screen.getByText('Open Food Facts'))
  expect(open).toHaveBeenCalledWith(OFF_TERMS_URL)
})

it.each(['en', 'es'])('says for the phone version that the how-to lines and figures are our own (%s)', async (language) => {
  await i18n.changeLanguage(language)
  const view = await render(<CreditsScreen />)
  expect(screen.getByText(/open-exercise-db\. (The how-to lines|Las indicaciones)/)).toBeTruthy()
  await view.unmount()
  jest.replaceProperty(Platform, 'OS', 'web')
  await render(<CreditsScreen />)
  expect(screen.getByText(/instructions and pictures come|instrucciones e imágenes vienen/)).toBeTruthy()
  jest.restoreAllMocks()
})
