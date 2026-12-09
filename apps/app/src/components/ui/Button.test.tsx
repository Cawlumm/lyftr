import { fireEvent, render, screen } from '@testing-library/react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { Button } from './Button'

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
})
