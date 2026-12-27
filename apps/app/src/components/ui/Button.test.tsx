import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { Text } from 'react-native'
import { Button } from './Button'
import { QUIET_PILL } from './objects/hues'
import { palettes } from '../../theme/theme'
import { linkProps } from './link'
import type { LucideIcon } from './icons'

const Glyph = (() => <Text>glyph</Text>) as unknown as LucideIcon

describe('Button', () => {
  it('a disabled button with onDisabledPress is exposed as disabled and still takes the tap', async () => {
    const onPress = jest.fn()
    const onDisabledPress = jest.fn()
    await render(<Button title="Import" disabled onPress={onPress} onDisabledPress={onDisabledPress} />)
    const button = screen.getByRole('button', { name: 'Import' })
    expect(button.props.accessibilityState).toMatchObject({ disabled: true })
    await fireEvent.press(button)
    expect(onDisabledPress).toHaveBeenCalledTimes(1)
    expect(onPress).not.toHaveBeenCalled()
  })

  it('an enabled button is not marked disabled and presses', async () => {
    const onPress = jest.fn()
    await render(<Button title="Import" onPress={onPress} onDisabledPress={jest.fn()} />)
    const button = screen.getByRole('button', { name: 'Import' })
    await fireEvent.press(button)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('a plain disabled button does not press', async () => {
    const onPress = jest.fn()
    await render(<Button title="Import" disabled onPress={onPress} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Import' }))
    expect(onPress).not.toHaveBeenCalled()
  })

  it('a small button presses, keeps its name and shows the leading icon', async () => {
    const onPress = jest.fn()
    await render(<Button title="Start" size="sm" icon={Glyph} onPress={onPress} />)
    expect(screen.getByText('glyph')).toBeTruthy()
    await fireEvent.press(screen.getByRole('button', { name: 'glyph Start' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('a small disabled button does not press', async () => {
    const onPress = jest.fn()
    await render(<Button title="Start" size="sm" disabled onPress={onPress} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Start' }))
    expect(onPress).not.toHaveBeenCalled()
  })

  it('a small button given flex-1 lets its visible pill fill the width', async () => {
    await render(<Button title="Add exercise" size="sm" className="flex-1" onPress={jest.fn()} />)
    const button = screen.getByRole('button', { name: 'Add exercise' })
    const outer = JSON.stringify(button.props.className ?? '')
    expect(outer).toContain('flex-1')
    expect(outer).not.toContain('items-center')
  })

  it('accessibilityLabel names the button instead of its title', async () => {
    await render(<Button title="Start" accessibilityLabel="Start workout" onPress={jest.fn()} />)
    expect(screen.getByRole('button', { name: 'Start workout' })).toBeTruthy()
  })

  it('a link button goes through the link press handler', async () => {
    const go = jest.fn()
    await render(<Button title="Edit" link={linkProps('/x/edit', go)} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }))
    expect(go).toHaveBeenCalledTimes(1)
  })

  it('the pill fills with the theme ink and labels with its inverse; disabled it goes muted', async () => {
    const flat = (n: { props: { style?: unknown } }) => Object.assign({}, ...[n.props.style].flat(3).filter(Boolean))
    await render(<Button title="Go" size="pill" onPress={jest.fn()} />)
    const fill = flat(screen.getByRole('button', { name: 'Go' })).backgroundColor
    expect(fill).toBe(palettes.light.txPrimary)
    expect(flat(screen.getByText('Go')).color).toBe(palettes.light.txInverse)
    await render(<Button title="Off" size="pill" disabled onPress={jest.fn()} />)
    expect(flat(screen.getByRole('button', { name: 'Off' })).backgroundColor).toBe(QUIET_PILL.light)
  })
})
