import { act, render, screen } from '@testing-library/react-native'
import { TapGuard, TAP_GUARD_MS } from './TapGuard'

afterEach(() => jest.useRealTimers())

it('takes the second tap of a double tap, then gets out of the way', async () => {
  jest.useFakeTimers()
  await render(<TapGuard />)
  expect(screen.getByTestId('tap-guard', { includeHiddenElements: true })).toBeTruthy()
  await act(async () => { jest.advanceTimersByTime(TAP_GUARD_MS) })
  expect(screen.queryByTestId('tap-guard', { includeHiddenElements: true })).toBeNull()
})
