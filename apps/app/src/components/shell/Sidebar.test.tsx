import { render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('./LiveWorkout', () => ({ LiveWorkout: () => { const { Text } = require('react-native'); return <Text>LIVE LINE</Text> } }))
jest.mock('./UserMenu', () => ({ UserMenu: () => null }))
jest.mock('./SkipLink', () => ({ SkipLink: () => null }))
let mockLit = 'home'
jest.mock('./useTabPress', () => ({ useTabPress: () => ({ lit: mockLit, press: jest.fn() }) }))

import { Sidebar } from './Sidebar'

const root = { style: { setProperty: jest.fn(), removeProperty: jest.fn() } }
beforeAll(() => { (globalThis as { document?: unknown }).document = { documentElement: root } })

it('leaves the running workout to Home\'s own button on Home, and shows it elsewhere', async () => {
  mockLit = 'home'
  const { rerender } = await render(<Sidebar {...({} as React.ComponentProps<typeof Sidebar>)} />)
  expect(screen.queryByText('LIVE LINE')).toBeNull()
  mockLit = 'train'
  await rerender(<Sidebar {...({} as React.ComponentProps<typeof Sidebar>)} key="train" />)
  expect(screen.getByText('LIVE LINE')).toBeTruthy()
})
