import { act, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n } from '@lyftr/shared'
import { useWorkoutSession } from '../../lib/lyftr'
import { noteScan, noteSuggestions, useUses } from '../../shop/free'
import { freeAccount, UNLIMITED } from '../../testing/freeAccount'
import { TipsUsed } from './TipsUsed'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
const SAYS = 'Your 3 free weight suggestions are used. With Pro they keep coming.'

beforeEach(async () => {
  await mockAsyncStorage.clear()
  await i18n.changeLanguage('en')
  useWorkoutSession.setState({ session: null })
  await freeAccount()
})

it('says it on one visit, once they are used up, and never again', async () => {
  const first = await render(<TipsUsed />)
  await settle()
  expect(screen.queryByText(SAYS)).toBeNull()
  await act(async () => { noteSuggestions(5) })
  await settle()
  expect(screen.getByText(SAYS)).toBeTruthy()
  await first.unmount()
  await render(<TipsUsed />)
  await settle()
  expect(screen.queryByText(SAYS)).toBeNull()
})

it('waits for the workout to end', async () => {
  useWorkoutSession.setState({ session: {} as never })
  await act(async () => { noteSuggestions(3) })
  await render(<TipsUsed />)
  await settle()
  expect(screen.queryByText(SAYS)).toBeNull()
  expect(useUses.getState().uses!.told).toBe(false)
})

it.each(UNLIMITED)('says nothing with %s', async (_name, arrange) => {
  await act(async () => { noteSuggestions(3) })
  await act(async () => { await arrange() })
  await render(<TipsUsed />)
  await settle()
  expect(screen.queryByText(SAYS)).toBeNull()
})

it('counts nothing while Pro is on: who loses it begins with all of them', async () => {
  await act(async () => { await UNLIMITED[0][1]() })
  await act(async () => { noteSuggestions(3); noteScan('5000112637922') })
  await settle()
  expect(useUses.getState().uses ?? { suggestions: 0, scans: 0 }).toMatchObject({ suggestions: 0, scans: 0 })
})
