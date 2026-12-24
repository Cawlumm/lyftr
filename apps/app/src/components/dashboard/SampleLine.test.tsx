import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { i18n } from '@lyftr/shared'
import { PhotoCredit } from '../food/PhotoCredit'
import { SampleLine } from './SampleLine'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('../shell/useSignOut', () => ({ useSignOut: () => ({ request: jest.fn(), sheet: null }) }))

beforeAll(async () => { await i18n.changeLanguage('en') })

// In px: a rem is 14 on a phone, where min-h-11 is 38.
it.each([
  ['the sample data line', <SampleLine key="s" />],
  ['the credit under searched food', <PhotoCredit key="c" data />],
] as const)('%s has a 44 point box of its own', async (_name, piece) => {
  await render(piece)
  expect(StyleSheet.flatten(screen.getByRole('button').props.style).minHeight).toBe(44)
})
