import { render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
const { SheetButton } = require('./SheetButton') as typeof import('./SheetButton')

// `min-h-12` is 3 rem, and a rem is 14 on a phone: 42.
it.each(['muted', 'lose'] as const)('%s, which has no fill, is 48 high all the same', async (variant) => {
  await render(<SheetButton variant={variant} label="Go" onPress={() => {}} />)
  expect(screen.getByRole('button').props.className ?? '').toContain('min-h-[48px]')
})
