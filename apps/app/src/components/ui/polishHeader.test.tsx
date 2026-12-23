import { render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import { PageHeader } from './PageHeader'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

it('puts back and the action on a row of their own, over a title of the one size and its line', async () => {
  await render(<PageHeader back={{ onPress: jest.fn(), label: 'Back' }} title="Plates" subtitle="What you own" action={<Text>act</Text>} />)
  const row = screen.getByTestId('back-row')
  const inRow = (text: string) => JSON.stringify(row.toJSON()).includes(text)
  expect([inRow('Back'), inRow('act'), inRow('Plates'), inRow('What you own')]).toEqual([true, true, false, false])
  expect(screen.getByRole('heading', { name: 'Plates' }).props.className).toContain('text-[30px]')
})

it('leaves a tab its large title', async () => {
  await render(<PageHeader title="Train" />)
  expect(screen.queryByTestId('back-row')).toBeNull()
  expect(screen.getByText('Train').props.className).not.toContain('text-[30px]')
})
