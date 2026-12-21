import { act, render, screen } from '@testing-library/react-native'
import * as Haptics from 'expo-haptics'

let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced, base: 0 }) }))
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  impactAsync: jest.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
  ImpactFeedbackStyle: { Light: 'light' },
}))

import { BuildingBar } from './BuildingBar'
import type { BuildPhase } from './buildingStage'

const has = (id: string) => screen.queryByTestId(id, { includeHiddenElements: true }) !== null

beforeEach(() => {
  mockReduced = false
  jest.clearAllMocks()
})

describe('BuildingBar', () => {
  it('shows the empty bar first', async () => {
    await render(<BuildingBar phase="split" />)
    expect(has('building-bar')).toBe(true)
    expect(has('building-largeLeft')).toBe(false)
    expect(has('building-smallLeft')).toBe(false)
  })

  it('adds layers as the phase advances', async () => {
    const view = await render(<BuildingBar phase="split" />)
    await view.rerender(<BuildingBar phase="match" />)
    expect(has('building-largeLeft') && has('building-largeRight')).toBe(true)
    expect(has('building-smallLeft')).toBe(false)
    await view.rerender(<BuildingBar phase="save" />)
    expect(has('building-smallLeft') && has('building-smallRight')).toBe(true)
  })

  it('keeps the plates when the lines restart for a retry', async () => {
    const view = await render(<BuildingBar phase="split" />)
    await view.rerender(<BuildingBar phase="match" />)
    await view.rerender(<BuildingBar phase={'split' as BuildPhase} />)
    expect(has('building-largeLeft')).toBe(true)
    await view.rerender(<BuildingBar phase="match" />)
    expect(has('building-largeRight')).toBe(true)
  })

  it('is hidden from assistive tech', async () => {
    await render(<BuildingBar phase="match" />)
    const box = screen.getByTestId('building-bar-box', { includeHiddenElements: true })
    expect(box.props['aria-hidden'] ?? box.props.accessibilityElementsHidden).toBe(true)
  })

  it('fires a success haptic once when done', async () => {
    const view = await render(<BuildingBar phase="save" />)
    expect(Haptics.notificationAsync).not.toHaveBeenCalled()
    await view.rerender(<BuildingBar phase="done" />)
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success')
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1)
  })

  it('falls back to a light impact when the success haptic is unavailable', async () => {
    ;(Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('no'))
    await render(<BuildingBar phase="done" />)
    await act(async () => {})
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light')
  })

  it('shows layers at once under reduced motion', async () => {
    mockReduced = true
    const view = await render(<BuildingBar phase="match" />)
    await view.rerender(<BuildingBar phase="done" />)
    for (const id of ['building-largeLeft', 'building-largeRight', 'building-smallLeft', 'building-smallRight']) {
      expect(has(id)).toBe(true)
      expect(JSON.stringify(screen.getByTestId(id, { includeHiddenElements: true }).props.style)).toContain('"opacity":1')
    }
  })
})
