import { fireEvent, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)

import { PageHeader } from './PageHeader'

describe('PageHeader', () => {
  it('renders the title without a back button by default', async () => {
    await render(<PageHeader title="Programs" />)
    expect(screen.getByText('Programs')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('back is a labelled button that calls onPress', async () => {
    const onPress = jest.fn()
    await render(<PageHeader title="Push" back={{ onPress, label: 'Back to Programs' }} />)
    await fireEvent.press(screen.getByRole('button', { name: 'Back to Programs' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('without a title the row is back and the action', async () => {
    await render(<PageHeader back={{ onPress: jest.fn(), label: 'Back' }} action={<Text>act</Text>} />)
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy()
    expect(screen.getByText('act')).toBeTruthy()
  })

  it('titleLines clamps the title', async () => {
    await render(<PageHeader title="A very long exercise name" titleLines={2} />)
    expect(screen.getByText('A very long exercise name').props.numberOfLines).toBe(2)
  })
})
