import { act, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { getAnimatedStyle } from 'react-native-reanimated'
import { barPlates, ROW } from './liftLayout'
import { SlidingBar } from './LiftRack'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }))

const loads = [[45, 10, 2.5], [35, 25], [45], [35, 5]].map((side) => barPlates(side, 'lbs'))
const bar = (i: number) => <SlidingBar steady draw={{ kind: 'bar', on: loads[i], all: loads }} width={350} size={ROW.tall} z={0.5} />

// Its types say it takes and returns nothing.
const opacity = (plate: unknown) => Number((getAnimatedStyle as unknown as (c: unknown) => { opacity?: number })(plate).opacity ?? 1)

/** How much of the innermost plate's place is covered. */
const covered = () => 1 - screen.getAllByTestId(/^plate-0:/).filter((_, i) => i % 2 === 0)
  .reduce((clear, p) => clear * (1 - opacity(p)), 1)

beforeEach(() => { jest.useFakeTimers() })
afterEach(() => { jest.useRealTimers() })

// 400 ms is a slow slide, 48 a quick one.
it.each([400, 48])('is never empty while a load gives way to the next, %i ms each', async (ms) => {
  const view = await render(bar(0))
  let least = 1
  for (const i of [1, 2, 3, 2, 1, 0]) {
    await view.rerender(bar(i))
    for (let t = 0; t < ms; t += 16) {
      await act(async () => { jest.advanceTimersByTime(16) })
      least = Math.min(least, covered())
    }
  }
  expect(least).toBeGreaterThan(0.75)
  await act(async () => { jest.advanceTimersByTime(1500) })
  const worn = screen.getAllByTestId(/^plate-/).filter((p) => opacity(p) > 0.01).map((p) => p.props.testID)
  expect([...new Set(worn)].sort()).toEqual(['plate-0:45', 'plate-1:10', 'plate-2:2.5'])
})
