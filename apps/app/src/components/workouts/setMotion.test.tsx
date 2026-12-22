import { act, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import * as Reanimated from 'react-native-reanimated'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import type { ActiveSessionExercise } from '@lyftr/shared'
import { haptic } from '../../lib/haptics'
import { FinishHop, SetsBar, setHaptic } from './setMotion'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))

// The package's own types say it takes and gives nothing.
const getAnimatedStyle = Reanimated.getAnimatedStyle as unknown as (view: unknown) => { opacity: number; transform: { translateY?: number }[] }

type Sets = ActiveSessionExercise['sets']
const sets = (done: number, total: number, warmups = 0) =>
  [...Array(warmups).fill({ is_warmup: true, completed: true }), ...Array.from({ length: total }, (_, i) => ({ completed: i < done }))] as unknown as Sets

const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })
const opacity = (part: number) => screen.getAllByTestId(`bar-part-${part}`, { includeHiddenElements: true }).map((v) => Number(getAnimatedStyle(v).opacity))
const loaded = () => [0, 1, 2].filter((p) => opacity(p).every((o) => o > 0.4)).length
const y = (id: string) => getAnimatedStyle(screen.getByTestId(id, { includeHiddenElements: true })).transform.find((t) => t.translateY !== undefined)!.translateY!

// Each frame of the bar is a full render pass, and a busy CI runner needs more than 5 s for eighty.
jest.setTimeout(30_000)
beforeEach(() => { jest.useFakeTimers(); mockReduced = false })
afterEach(() => jest.useRealTimers())

describe('SetsBar', () => {
  it.each([[0, 3, 0], [1, 3, 1], [1, 4, 0], [2, 4, 1], [3, 4, 2], [4, 4, 3], [1, 1, 3], [0, 0, 0]])('%i of %i sets puts %i parts on', async (done, total, parts) => {
    await render(<SetsBar id={0} sets={sets(done, total)} />)
    await wait(16)
    expect(loaded()).toBe(parts)
  })

  it('takes a part on with a set and off again when it is unticked, however fast', async () => {
    const view = await render(<SetsBar id={0} sets={sets(0, 3)} />)
    for (const n of [1, 2, 1, 2, 3, 2]) { await view.rerender(<SetsBar id={0} sets={sets(n, 3)} />); await wait(30) }
    await wait(1500)
    expect(loaded()).toBe(2)
  })

  it('hops on the last set, not when an unfinished one is removed or another exercise takes its place', async () => {
    const rest = async () => { await wait(16); return y('lyftr-bar') }
    const peak = async () => { let top = 0; const from = y('lyftr-bar'); for (let i = 0; i < 20; i++) { await wait(16); top = Math.min(top, y('lyftr-bar') - from) } return top }
    const view = await render(<SetsBar id={0} sets={sets(2, 3)} />)
    await rest()
    await view.rerender(<SetsBar id={0} sets={sets(3, 3)} />)
    expect(await peak()).toBeLessThan(-6)
    await wait(800)
    await view.rerender(<SetsBar id={1} sets={sets(1, 3)} />)
    expect(await peak()).toBe(0)
    await wait(800)
    await view.rerender(<SetsBar id={2} sets={sets(3, 3)} />)
    expect(await peak()).toBe(0)
    await view.rerender(<SetsBar id={2} sets={sets(2, 3)} />)
    await wait(800)
    await view.rerender(<SetsBar id={2} sets={sets(2, 2)} />)
    expect(await peak()).toBe(0)
    expect(loaded()).toBe(3)
  })

  it('only fades under reduced motion', async () => {
    mockReduced = true
    const view = await render(<SetsBar id={0} sets={sets(2, 3)} />)
    await wait(16)
    const from = y('lyftr-bar')
    await view.rerender(<SetsBar id={0} sets={sets(3, 3)} />)
    for (let i = 0; i < 20; i++) { await wait(16); expect(y('lyftr-bar')).toBe(from) }
    expect(loaded()).toBe(3)
  })
})

it('FinishHop hops for a finished exercise and stays put when it is reopened', async () => {
  const box = (n: number) => <FinishHop sets={sets(n, 2)}><Text>done</Text></FinishHop>
  const view = await render(box(1))
  const at = () => getAnimatedStyle(screen.getByText('done').parent).transform[0].translateY
  await view.rerender(box(2))
  await wait(120)
  expect(at()).toBeLessThan(-4)
  await wait(400)
  expect(at()).toBe(0)
  await view.rerender(box(1))
  await wait(120)
  expect(at()).toBe(0)
})

it('a set is a firm tap, the last one of an exercise a success', () => {
  const commit = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
  const success = jest.spyOn(haptic, 'success').mockImplementation(() => {})
  setHaptic(sets(1, 3))
  expect(commit).toHaveBeenCalledTimes(1)
  setHaptic(sets(3, 3, 1))
  expect(success).toHaveBeenCalledTimes(1)
  expect(commit).toHaveBeenCalledTimes(1)
})
