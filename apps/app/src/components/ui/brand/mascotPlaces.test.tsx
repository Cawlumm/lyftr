import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n } from '@lyftr/shared'
import { MASCOT_WALK } from '../../../theme/lyftrMotion'

let mockReduced = false
const mockTiming = jest.fn()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return {
    ...actual,
    __esModule: true,
    default: actual.default,
    withTiming: (to: number, config?: object) => {
      mockTiming(to, config)
      return actual.withTiming(to, config)
    },
  }
})
jest.mock('../../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced }) }))
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { AuthStack } from '../../AuthStack'
import { HomeHero } from '../../dashboard/HomeHero'
import { TowerCard } from '../../progress/ShareCards'
import { FirstWeighIn } from '../../weight/WeightParts'
import { walkFrame, WeightHill } from '../../weight/WeightHill'
import { LittleDataCard } from '../../yearReview/LittleDataCard'
import { EmptyState } from '../EmptyState'
import { ErrorState } from '../ErrorState'
import { Lock } from '../icons'
import { BRAND_FILES, MASCOT_FIGURE } from './index'

// Every mascot drawn, by file.
const drawn = () => {
  const files: string[] = []
  const walk = (node: any) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    for (const source of [node.props?.source, node.props?.src].flat()) {
      const found = String(source?.testUri ?? source?.uri ?? '').match(/mascot-(\w+)/)
      if (found) files.push(found[1])
    }
    walk(node.children)
  }
  walk(screen.toJSON())
  return [...new Set(files)]
}

beforeAll(() => i18n.changeLanguage('en'))
beforeEach(() => { mockReduced = false })

it('has a figure for every pose, with its feet inside it', () => {
  const poses = Object.keys(BRAND_FILES).filter((k) => k.startsWith('mascot'))
  expect(Object.keys(MASCOT_FIGURE).sort()).toEqual(poses.sort())
  for (const f of Object.values(MASCOT_FIGURE)) {
    expect(f.left).toBeLessThan(f.feetCenter)
    expect(f.feetCenter).toBeLessThan(f.right)
    expect(f.top).toBeLessThan(f.bottom)
  }
})

describe('the pose in each place', () => {
  it.each([
    // He waves as he lands there, under the key.
    ['sign-in and sign-up', <AuthStack key="a" heading="h" subtitle="s">{null}</AuthStack>, ['buddy', 'key']],
    ['an empty list', <EmptyState key="e" icon={Lock} title="t" />, ['plate']],
    ['an empty list that names one', <EmptyState key="p" icon={Lock} title="t" pose="mascotBoard" />, ['board']],
    ['a small empty state', <EmptyState key="c" icon={Lock} title="t" compact />, []],
    ['a page that did not load', <ErrorState key="x" size="page" title="t" message="m" />, ['plug']],
    ['a part that did not load', <ErrorState key="s" title="t" message="m" />, []],
    ['the first weigh-in', <FirstWeighIn key="w" />, ['scale']],
    ['a year too early', <LittleDataCard key="y" review={{ year: 2026, workouts: 0, min_workouts: 10 } as never} />, ['party']],
    ['a day off', <HomeHero key="h" title="t" rack={null} main={{ title: 'go', onPress: () => {} }} buddy />, ['rest']],
    ["the tower's picture to send", <TowerCard key="t" title="t" layout={{ plates: [], before: [], height: 300 } as never} />, ['lookup']],
  ])('%s', async (_, element, pose) => {
    await render(element)
    expect(drawn()).toEqual(pose)
  })
})

describe('the walk up the weight hill', () => {
  const day = (d: number, lbs: number) => ({ day: `2026-12-0${d}`, lbs, average: lbs })
  const hill = async () => {
    await render(<WeightHill unit="lbs" points={[day(1, 180), day(2, 179), day(3, 178)]} />)
    await fireEvent(screen.getByTestId('weight-hill'), 'layout', { nativeEvent: { layout: { width: 358 } } })
  }
  const frame = (i: number) => screen.getByTestId(`walk-frame-${i}`, { includeHiddenElements: true })
  const load = async () => {
    for (let i = 0; i < 3; i++) await fireEvent(frame(i), 'loadEnd')
  }
  const total = MASCOT_WALK.steps.length * MASCOT_WALK.stepMs
  beforeEach(() => mockTiming.mockClear())

  it('takes its steps for about a second and then stands', () => {
    expect(total).toBeGreaterThan(800)
    expect(total).toBeLessThan(1300)
    expect(MASCOT_WALK.steps.map((_, i) => walkFrame(i * MASCOT_WALK.stepMs))).toEqual([...MASCOT_WALK.steps])
    expect(walkFrame(total)).toBe(MASCOT_WALK.rest)
    expect(walkFrame(total * 100)).toBe(MASCOT_WALK.rest)
  })

  it('sets off once, when all three pictures are in', async () => {
    await hill()
    await fireEvent(frame(0), 'loadEnd')
    expect(mockTiming).not.toHaveBeenCalled()
    await load()
    await load()
    expect(mockTiming).toHaveBeenCalledTimes(1)
    expect(mockTiming).toHaveBeenCalledWith(total, expect.objectContaining({ duration: total }))
  })

  it('is simply there with reduced motion', async () => {
    mockReduced = true
    await hill()
    await act(load)
    expect(mockTiming).not.toHaveBeenCalled()
    expect(frame(MASCOT_WALK.rest)).toHaveStyle({ opacity: 1 })
    expect(frame(0)).toHaveStyle({ opacity: 0 })
  })
})
