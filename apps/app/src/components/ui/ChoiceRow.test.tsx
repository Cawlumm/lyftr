import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => ({ reduced: mockReduced, base: 180 }) }))
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const withTiming = jest.fn((to: number) => to)
  return new Proxy(actual, { get: (target, key) => (key === 'withTiming' ? withTiming : target[key]) })
})

import { Text } from 'react-native'
import { withTiming } from 'react-native-reanimated'
import { ChoiceGroup } from './choice'
import { ChoiceRow } from './ChoiceRow'
import { ChoiceTile, SmallChoiceTile, tileSize } from './ChoiceTile'

const timing = withTiming as unknown as jest.Mock

describe('ChoiceRow', () => {
  beforeEach(() => {
    mockReduced = false
    timing.mockClear()
  })

  it('radio: exposes role, name with detail and checked state, and presses', async () => {
    const onPress = jest.fn()
    await render(<ChoiceRow label="Alpha" detail="First" selected={false} onPress={onPress} object={null} />)
    const row = screen.getByRole('radio', { name: 'Alpha. First', checked: false })
    expect(row.props.accessibilityState).toMatchObject({ checked: false, selected: false, disabled: false })
    await fireEvent.press(row)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('shows its label and detail', async () => {
    await render(<ChoiceRow label="Alpha" detail="First" selected onPress={jest.fn()} object={null} />)
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(screen.getByText('First')).toBeTruthy()
    expect(screen.getByRole('radio', { checked: true })).toBeTruthy()
  })

  it('checkbox: role checkbox, several can be on in a group', async () => {
    const onA = jest.fn()
    const onB = jest.fn()
    await render(
      <ChoiceGroup label="Kit" multiple>
        <ChoiceRow control="checkbox" label="A" selected onPress={onA} object={null} />
        <ChoiceRow control="checkbox" label="B" selected={false} onPress={onB} object={null} />
      </ChoiceGroup>,
    )
    expect(screen.getByLabelText('Kit').props.accessibilityRole).toBe('group')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'A', checked: true })).toBeTruthy()
    await fireEvent.press(screen.getByRole('checkbox', { name: 'B' }))
    expect(onB).toHaveBeenCalled()
    await fireEvent.press(screen.getByRole('checkbox', { name: 'A' }))
    expect(onA).toHaveBeenCalled()
  })

  it('a single-choice group is a named radiogroup', async () => {
    await render(
      <ChoiceGroup label="Goal">
        <ChoiceRow label="A" selected={false} onPress={jest.fn()} object={null} />
      </ChoiceGroup>,
    )
    expect(screen.getByLabelText('Goal').props.accessibilityRole).toBe('radiogroup')
  })

  it('disabled: announced as disabled and takes no press', async () => {
    const onPress = jest.fn()
    await render(<ChoiceRow label="Alpha" selected={false} onPress={onPress} disabled object={null} />)
    const row = screen.getByRole('radio', { name: 'Alpha' })
    expect(row.props.accessibilityState).toMatchObject({ disabled: true })
    await fireEvent.press(row)
    expect(onPress).not.toHaveBeenCalled()
  })

  it('renders the object slot', async () => {
    await render(<ChoiceRow label="Alpha" selected={false} onPress={jest.fn()} object={<Text>art</Text>} />)
    expect(screen.getByText('art')).toBeTruthy()
  })

  it('animates a change of selection with three timings', async () => {
    const view = await render(<ChoiceRow label="Alpha" selected={false} onPress={jest.fn()} object={null} />)
    timing.mockClear()
    await view.rerender(<ChoiceRow label="Alpha" selected onPress={jest.fn()} object={null} />)
    expect(timing).toHaveBeenCalledTimes(3)
    expect(timing.mock.calls.map((c) => c[1].duration).sort()).toEqual([180, 220, 240])
  })

  it('reduced motion: a change of selection is instant', async () => {
    mockReduced = true
    const view = await render(<ChoiceRow label="Alpha" selected={false} onPress={jest.fn()} object={null} />)
    await view.rerender(<ChoiceRow label="Alpha" selected onPress={jest.fn()} object={null} />)
    expect(timing).not.toHaveBeenCalled()
    expect(screen.getByRole('radio', { checked: true })).toBeTruthy()
  })
})

describe('ChoiceTile', () => {
  beforeEach(() => { mockReduced = false; timing.mockClear() })

  it('is a radio named by its label and detail, both drawn on a small phone too', async () => {
    const onPress = jest.fn()
    const tile = (compact: boolean) => <ChoiceTile label="Alpha" detail="First" selected={false} onPress={onPress} height={200} art={90} compact={compact} object={<Text>art</Text>} />
    const view = await render(tile(false))
    expect(screen.getByText('First')).toBeTruthy()
    await view.rerender(tile(true))
    expect(screen.getByText('First')).toBeTruthy()
    await fireEvent.press(screen.getByRole('radio', { name: 'Alpha. First' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('the small one is a checkbox when several may be picked', async () => {
    await render(<SmallChoiceTile control="checkbox" label="Barbell" selected onPress={jest.fn()} object={null} />)
    expect(screen.getByRole('checkbox', { name: 'Barbell', checked: true })).toBeTruthy()
  })

  it.each([
    // room, compact, height, picture
    [556, false, 272, 144],
    [463, false, 226, 118],
    [900, false, 276, 144],
    [300, false, 176, 68],
    [0, false, 176, 68],
    [272, true, 140, 56],
    [320, true, 154, 64],
  ])('%i px of room (compact: %s) makes tiles %i tall with a %i picture', (room, compact, height, art) => {
    expect(tileSize(room, compact)).toEqual({ height, art })
  })
})
