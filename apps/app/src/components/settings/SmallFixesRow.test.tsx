import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { SmallFixesRow } from './SmallFixesRow'
import { useFixesWanted } from '../../lib/smallFixes'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
let mockOffered = true
const mockSet = jest.fn(async () => {})
jest.mock('../../lib/smallFixes', () => {
  const { create } = jest.requireActual('zustand')
  return { fixesOffered: () => mockOffered, readFixesWanted: async () => {}, setFixesWanted: (...a: []) => mockSet(...a), useFixesWanted: create(() => ({ wanted: null })) }
})
beforeEach(async () => { mockOffered = true; mockSet.mockClear(); await act(async () => useFixesWanted.setState({ wanted: true })) })

it('offers the switch in a store build and passes the choice on', async () => {
  await render(<SmallFixesRow />)
  const toggle = screen.getByRole('switch', { name: 'Get small fixes automatically' })
  expect(toggle.props.value).toBe(true)
  await fireEvent(toggle, 'valueChange', false)
  expect(mockSet).toHaveBeenCalledWith(false)
})

it('is not there where nothing loads fixes, or before the phone has said', async () => {
  mockOffered = false
  const { toJSON, rerender } = await render(<SmallFixesRow />)
  expect(toJSON()).toBeNull()
  mockOffered = true
  await act(async () => useFixesWanted.setState({ wanted: null }))
  await rerender(<SmallFixesRow />)
  expect(toJSON()).toBeNull()
})
