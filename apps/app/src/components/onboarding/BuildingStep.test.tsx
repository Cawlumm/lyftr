import { act, render, screen } from '@testing-library/react-native'

let mockReduced = false
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))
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
import * as fs from 'fs'
import * as path from 'path'
import * as Haptics from 'expo-haptics'
import { BuildingStep, LAYERS_CAP_MS } from './BuildingStep'
import * as preload from './preloadArt'

const day = (name: string, exercise: string) => ({ order_index: 0, is_rest_day: false, name, exercises: [{ exercise: { name: exercise }, sets: [] }] })
const PROGRAM = { id: 1, days: [day('Push', 'Bench Press'), day('Pull', 'Barbell Row'), day('Legs', 'Back Squat')] } as unknown as Program
const has = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true }) !== null
let createStarter: jest.SpyInstance
const onDone = jest.fn()
const onBuilt = jest.fn()
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms) })

const mount = () =>
  render(<BuildingStep step={4} total={5} answers={{ equipment: [] } as never} clientId="c1" program={null} onBuilt={onBuilt} onSkip={jest.fn()} onDone={onDone} />)

beforeEach(() => {
  mockReduced = false
  jest.useFakeTimers()
  jest.clearAllMocks()
  createStarter = jest.spyOn(client.programAPI, 'createStarter')
})
afterEach(() => {
  createStarter.mockRestore()
  jest.useRealTimers()
})

describe('BuildingStep timeline', () => {
  it('an instant server: plates one at a time, plan facts as captions, done no sooner than 2.4 s', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    expect(createStarter).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Choosing your weekly split')).toBeTruthy()
    expect(has('building-largeLeft')).toBe(false)
    await advance(430)
    expect(has('building-largeLeft')).toBe(true)
    expect(has('building-largeRight')).toBe(false)
    expect(screen.getByText('Push · Bench Press')).toBeTruthy()
    await advance(420)
    expect(has('building-largeRight')).toBe(true)
    expect(screen.getByText('Pull · Barbell Row')).toBeTruthy()
    await advance(420)
    expect(has('building-smallLeft')).toBe(true)
    expect(has('building-smallRight')).toBe(false)
    expect(screen.getByText('Legs · Back Squat')).toBeTruthy()
    await advance(360)
    expect(has('building-smallRight')).toBe(true)
    expect(screen.getByText('Legs · Back Squat')).toBeTruthy()
    await advance(1000)
    expect(screen.getByText('Your plan is ready')).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
    await advance(2760 - 430 - 420 - 420 - 360 - 1000)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onBuilt).toHaveBeenCalledWith(PROGRAM)
  })

  it('never finishes before 2.4 s even when answered at once', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await advance(2399)
    expect(onDone).not.toHaveBeenCalled()
    await advance(400)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a slow server holds on the large plates with stage words, then carries on from the answer', async () => {
    let resolve!: (p: Program) => void
    createStarter.mockReturnValue(new Promise<Program>((r) => (resolve = r)))
    await mount()
    await advance(10000)
    expect(has('building-largeRight')).toBe(true)
    expect(has('building-smallLeft')).toBe(false)
    expect(screen.getByText('Matching your equipment')).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
    await act(async () => resolve(PROGRAM))
    await advance(10)
    expect(has('building-smallLeft')).toBe(true)
    expect(screen.getByText('Push · Bench Press')).toBeTruthy()
    await advance(1400)
    expect(onDone).not.toHaveBeenCalled()
    await advance(100)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('switches only the beats still to come to plan facts when the answer lands midway', async () => {
    let resolve!: (p: Program) => void
    createStarter.mockReturnValue(new Promise<Program>((r) => (resolve = r)))
    await mount()
    await advance(1000)
    expect(screen.getByText('Matching your equipment')).toBeTruthy()
    await act(async () => resolve(PROGRAM))
    await advance(10)
    expect(screen.getByText('Matching your equipment')).toBeTruthy()
    await advance(260)
    expect(screen.getByText('Push · Bench Press')).toBeTruthy()
  })

  it('falls back to stage words when the plan has no named days', async () => {
    createStarter.mockResolvedValue({ id: 1, days: [] } as unknown as Program)
    await mount()
    await advance(1300)
    expect(screen.getByText('Saving your plan')).toBeTruthy()
  })

  it('announces one caption in one polite live region', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await advance(900)
    const regions = screen.queryAllByText(/./, { includeHiddenElements: true }).filter((n) => n.props.accessibilityLiveRegion === 'polite')
    expect(regions).toHaveLength(1)
    expect(screen.getByText('Pull · Barbell Row').props.accessibilityLiveRegion).toBe('polite')
  })

  it('does not stage anything for a plan already built', async () => {
    await render(<BuildingStep step={4} total={5} answers={{ equipment: [] } as never} clientId="c1" program={PROGRAM} onBuilt={onBuilt} onSkip={jest.fn()} onDone={onDone} />)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(createStarter).not.toHaveBeenCalled()
  })
})

describe('BuildingStep reduced motion', () => {
  beforeEach(() => {
    mockReduced = true
  })

  it('shows plates in place beat by beat on a 450 ms cadence and finishes in about 2.4 s', async () => {
    createStarter.mockResolvedValue(PROGRAM)
    await mount()
    await advance(310)
    expect(has('building-largeLeft')).toBe(true)
    expect(has('building-largeRight')).toBe(false)
    await advance(450)
    expect(has('building-largeRight')).toBe(true)
    expect(has('building-glint-largeLeft')).toBe(false)
    await advance(450)
    await advance(450)
    expect(has('building-smallRight')).toBe(true)
    expect(Haptics.notificationAsync).not.toHaveBeenCalled()
    await advance(450)
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
    await advance(300)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
  })
})

describe('BuildingStep failure', () => {
  it('shows the error within 320 ms of the first beat, keeps the plates, and a retry continues from them', async () => {
    createStarter.mockRejectedValueOnce(new Error('down'))
    await mount()
    await advance(300)
    expect(screen.queryByText('Try again')).toBeNull()
    await advance(30)
    expect(screen.getByText('Try again')).toBeTruthy()
    expect(screen.getByText('Skip. I\'ll build my own later')).toBeTruthy()
    expect(has('building-bar')).toBe(true)

    await advance(5000)
    let resolve!: (p: Program) => void
    createStarter.mockReturnValueOnce(new Promise<Program>((r) => (resolve = r)))
    await act(async () => { fireEvent.press(screen.getByText('Try again')) })
    expect(createStarter).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Try again')).toBeNull()
    expect(has('building-largeLeft')).toBe(false)
    await advance(430)
    expect(has('building-largeLeft')).toBe(true)
    await act(async () => resolve(PROGRAM))
    await advance(2800)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('keeps the plates it had when the failure comes after some are on', async () => {
    let reject!: (e: Error) => void
    createStarter.mockReturnValueOnce(new Promise<Program>((_, r) => (reject = r)))
    await mount()
    await advance(900)
    expect(has('building-largeRight')).toBe(true)
    await act(async () => reject(new Error('down')))
    await advance(400)
    expect(screen.getByText('Try again')).toBeTruthy()
    expect(has('building-largeLeft') && has('building-largeRight')).toBe(true)
    expect(has('building-smallLeft')).toBe(false)
  })

  describe('waiting for the layers', () => {
    let release!: () => void
    beforeEach(() => {
      jest.spyOn(preload, 'preloadBuildingLayers').mockReturnValue(new Promise<void>((r) => (release = r)))
    })
    afterEach(() => jest.restoreAllMocks())

    it('fires the request at once but holds the stage, showing the bare skeleton, until the layers are in', async () => {
      createStarter.mockResolvedValue(PROGRAM)
      await mount()
      expect(createStarter).toHaveBeenCalledTimes(1)
      await advance(LAYERS_CAP_MS - 50)
      expect(has('building-bar-skeleton')).toBe(true)
      expect(has('building-bar')).toBe(false)
      expect(onDone).not.toHaveBeenCalled()
      await act(async () => { release(); await jest.advanceTimersByTimeAsync(0) })
      expect(has('building-bar-skeleton')).toBe(false)
      expect(has('building-bar')).toBe(true)
      expect(has('building-largeLeft')).toBe(false)
      await advance(430)
      expect(has('building-largeLeft')).toBe(true)
    })

    it('counts its dwell from the moment the layers are ready', async () => {
      createStarter.mockResolvedValue(PROGRAM)
      await mount()
      await advance(1500)
      await act(async () => release())
      await advance(2300)
      expect(onDone).not.toHaveBeenCalled()
      await advance(600)
      expect(onDone).toHaveBeenCalledTimes(1)
    })

    it('goes ahead at the cap when the layers never arrive', async () => {
      createStarter.mockResolvedValue(PROGRAM)
      await mount()
      await advance(LAYERS_CAP_MS + 430)
      expect(has('building-largeLeft')).toBe(true)
    })

    it('shows the error after a failure while the layers were pending', async () => {
      createStarter.mockRejectedValueOnce(new Error('down'))
      await mount()
      await advance(LAYERS_CAP_MS + 330)
      expect(screen.getByText('Try again')).toBeTruthy()
    })
  })
})

describe('no timer-driven state outside the scheduler', () => {
  it.each(['BuildingStep.tsx', 'BuildingBar.tsx', 'BuildingCaption.tsx'])('%s sets no state from a timeout', (file) => {
    const src = fs.readFileSync(path.join(__dirname, file), 'utf8')
    expect(src).not.toMatch(/setTimeout\([^)]*\bset[A-Z]/)
    expect(src).not.toMatch(/setInterval/)
  })
})
