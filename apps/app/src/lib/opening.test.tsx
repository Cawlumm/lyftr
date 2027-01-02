import { act, render } from '@testing-library/react-native'
import * as SplashScreen from 'expo-splash-screen'
import { Text } from 'react-native'
import { FirstPage, OPENING_MS, openingDone, resetOpening, useOpeningLimit, waitsForPage } from './opening'

jest.mock('expo-splash-screen', () => ({ hideAsync: jest.fn(async () => {}) }))
const hide = SplashScreen.hideAsync as jest.Mock

function Root({ wait }: { wait: boolean }) {
  useOpeningLimit()
  return <FirstPage wait={wait}><Text>page</Text></FirstPage>
}

beforeEach(() => { jest.useFakeTimers(); resetOpening(); hide.mockClear() })
afterEach(() => jest.useRealTimers())
const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })

it('goes as soon as a page that needs no data is drawn', async () => {
  await render(<Root wait={false} />)
  await pass(100)
  expect(hide).toHaveBeenCalledTimes(1)
})

it('stays over Home until Home says it is drawn', async () => {
  await render(<Root wait />)
  await pass(OPENING_MS - 500)
  expect(hide).not.toHaveBeenCalled()
  await act(async () => { openingDone() })
  await pass(100)
  expect(hide).toHaveBeenCalledTimes(1)
})

it.each([
  ['(tabs)', true], ['+not-found', true], ['(legacy)/food/index', true],
  ['(auth)', false], ['onboarding', false], ['year-review', false],
])('%s waits: %s', (name, waits) => expect(waitsForPage(name)).toBe(waits))

it('goes at the limit when Home never comes, and only once', async () => {
  await render(<Root wait />)
  await pass(OPENING_MS + 100)
  expect(hide).toHaveBeenCalledTimes(1)
  await act(async () => { openingDone() })
  await pass(100)
  expect(hide).toHaveBeenCalledTimes(1)
})
