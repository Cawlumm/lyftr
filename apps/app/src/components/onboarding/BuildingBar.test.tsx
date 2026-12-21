import { act, render, screen } from '@testing-library/react-native'
import * as Haptics from 'expo-haptics'

let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  impactAsync: jest.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}))

import { BuildingBar } from './BuildingBar'
import { BEAT } from './buildingStage'

const has = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true }) !== null
const ALL = ['largeLeft', 'largeRight', 'smallLeft', 'smallRight']

beforeEach(() => {
  mockReduced = false
  jest.useFakeTimers()
  jest.clearAllMocks()
})
afterEach(() => jest.useRealTimers())

describe('BuildingBar', () => {
  it('shows the bare bar on the first beat', async () => {
    await render(<BuildingBar beat={BEAT.bare} />)
    expect(has('building-bar')).toBe(true)
    expect(ALL.some((n) => has(`building-${n}`))).toBe(false)
  })

  it('adds one plate per beat, in order, and keeps them', async () => {
    const view = await render(<BuildingBar beat={BEAT.bare} />)
    const on = () => ALL.filter((n) => has(`building-${n}`))
    await view.rerender(<BuildingBar beat={BEAT.largeLeft} />)
    expect(on()).toEqual(['largeLeft'])
    await view.rerender(<BuildingBar beat={BEAT.largeRight} />)
    expect(on()).toEqual(['largeLeft', 'largeRight'])
    await view.rerender(<BuildingBar beat={BEAT.smallLeft} />)
    expect(on()).toEqual(['largeLeft', 'largeRight', 'smallLeft'])
    await view.rerender(<BuildingBar beat={BEAT.smallRight} />)
    await view.rerender(<BuildingBar beat={BEAT.hold} />)
    expect(on()).toEqual(ALL)
  })

  it('is hidden from assistive tech', async () => {
    await render(<BuildingBar beat={BEAT.largeRight} />)
    const box = screen.getByTestId('building-bar-box', { includeHiddenElements: true })
    expect(box.props['aria-hidden'] ?? box.props.accessibilityElementsHidden).toBe(true)
  })

  it('renders the bar that dips and a glint over each plate that goes on', async () => {
    const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
    expect(has('building-bar-body')).toBe(true)
    expect(has('building-glint-largeLeft')).toBe(true)
    expect(has('building-glint-largeRight')).toBe(false)
    await view.rerender(<BuildingBar beat={BEAT.largeRight} />)
    expect(has('building-glint-largeRight')).toBe(true)
  })

  it('taps a light haptic when a plate seats, not when it starts', async () => {
    await render(<BuildingBar beat={BEAT.largeLeft} />)
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
    await act(async () => { await jest.advanceTimersByTimeAsync(170) })
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light')
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1)
  })

  it('fires the success haptic once, on the lift', async () => {
    const view = await render(<BuildingBar beat={BEAT.hold} />)
    expect(Haptics.notificationAsync).not.toHaveBeenCalled()
    await view.rerender(<BuildingBar beat={BEAT.lift} />)
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success')
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
  })

  it('falls back to a light impact when the success haptic is unavailable', async () => {
    ;(Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('no'))
    await render(<BuildingBar beat={BEAT.lift} />)
    await act(async () => {})
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light')
  })

  it('stops its haptic timers on unmount', async () => {
    const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
    await view.unmount()
    await act(async () => { await jest.advanceTimersByTimeAsync(500) })
    expect(Haptics.impactAsync).not.toHaveBeenCalled()
  })

  describe('reduced motion', () => {
    beforeEach(() => {
      mockReduced = true
    })

    it('puts plates on in place with no glint, dip or plate haptic', async () => {
      const view = await render(<BuildingBar beat={BEAT.largeLeft} />)
      await view.rerender(<BuildingBar beat={BEAT.smallRight} />)
      expect(ALL.every((n) => has(`building-${n}`))).toBe(true)
      expect(ALL.some((n) => has(`building-glint-${n}`))).toBe(false)
      await act(async () => { await jest.advanceTimersByTimeAsync(1000) })
      expect(Haptics.impactAsync).not.toHaveBeenCalled()
      expect(Haptics.notificationAsync).not.toHaveBeenCalled()
    })

    it('still gives the success haptic at the end', async () => {
      await render(<BuildingBar beat={BEAT.lift} />)
      expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
    })
  })
})
