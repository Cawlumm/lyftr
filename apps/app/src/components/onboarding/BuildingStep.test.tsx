import { act, render, screen } from '@testing-library/react-native'

let mockReduced = false
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced, base: 0 }) }))
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  impactAsync: jest.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

import { fireEvent } from '@testing-library/react-native'
import type { Program } from '@lyftr/shared'
import { client } from '../../lib/lyftr'
import { BuildingStep, MIN_BUILD_MS, STAGE_MS } from './BuildingStep'

const PROGRAM = { id: 1 } as unknown as Program
const has = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true }) !== null
let createStarter: jest.SpyInstance
const onDone = jest.fn()

const mount = () =>
  render(<BuildingStep step={4} total={5} answers={{ equipment: [] } as never} clientId="c1" program={null} onBuilt={jest.fn()} onSkip={jest.fn()} onDone={onDone} />)

beforeEach(() => {
  mockReduced = false
  jest.useFakeTimers()
  onDone.mockClear()
  createStarter = jest.spyOn(client.programAPI, 'createStarter')
})
afterEach(() => {
  createStarter.mockRestore()
  jest.useRealTimers()
})

describe('BuildingStep bar', () => {
  it('follows the request: large plates while it is out, small on the answer, then leaves after the lift', async () => {
    let resolve!: (p: Program) => void
    createStarter.mockReturnValue(new Promise<Program>((r) => (resolve = r)))
    await mount()
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS) })
    expect(has('building-largeLeft')).toBe(true)
    expect(has('building-smallLeft')).toBe(false)
    await act(async () => resolve(PROGRAM))
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS) })
    expect(has('building-smallLeft')).toBe(true)
    await act(async () => { await jest.advanceTimersByTimeAsync(800) })
    expect(onDone).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(200) })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('shows the bare bar for a beat even when the server answers at once, without delaying the request', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    expect(createStarter).toHaveBeenCalledTimes(1)
    expect(has('building-largeLeft')).toBe(false)
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS - 20) })
    expect(has('building-largeLeft')).toBe(false)
    await act(async () => { await jest.advanceTimersByTimeAsync(20) })
    expect(has('building-largeLeft')).toBe(true)
    expect(has('building-smallLeft')).toBe(false)
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS) })
    expect(has('building-smallLeft')).toBe(true)
  })

  it('does not stretch the screen past the minimum hold for a fast answer (reduced motion)', async () => {
    mockReduced = true
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await act(async () => { await jest.advanceTimersByTimeAsync(MIN_BUILD_MS - 10) })
    expect(onDone).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(20) })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('does not wait for the lift under reduced motion', async () => {
    mockReduced = true
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await act(async () => { await jest.advanceTimersByTimeAsync(1250) })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('keeps the plates on failure, and a retry continues from them', async () => {
    createStarter.mockRejectedValueOnce(new Error('down'))
    await mount()
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS) })
    expect(has('building-largeLeft')).toBe(true)
    expect(screen.getByText('Try again')).toBeTruthy()
    expect(has('building-smallLeft')).toBe(false)
    let resolve!: (p: Program) => void
    createStarter.mockReturnValueOnce(new Promise<Program>((r) => (resolve = r)))
    await act(async () => { fireEvent.press(screen.getByText('Try again')) })
    expect(has('building-largeLeft')).toBe(true)
    expect(createStarter).toHaveBeenCalledTimes(2)
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS) })
    await act(async () => resolve(PROGRAM))
    await act(async () => { await jest.advanceTimersByTimeAsync(STAGE_MS) })
    expect(has('building-smallRight')).toBe(true)
  })

  it('changes nothing on its own: with the request pending no plate is added by time', async () => {
    createStarter.mockReturnValue(new Promise<Program>(() => {}))
    await mount()
    await act(async () => { await jest.advanceTimersByTimeAsync(10000) })
    expect(has('building-smallLeft')).toBe(false)
  })
})
