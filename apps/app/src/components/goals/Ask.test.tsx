// An answer moves the page on only after his hop, a second answer replaces the first, and leaving the
// page drops the one on its way.
import { act, fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))

import { Answers, Page } from './Ask'

const onPick = jest.fn()
const page = (title: string) => (
  <Page title={title} pose="mascotLens">
    <Answers label={title} answers={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }]} onPick={onPick} />
  </Page>
)
const tap = (name: string) => fireEvent.press(screen.getByRole('radio', { name }))
const wait = () => act(async () => { jest.advanceTimersByTime(400) })

beforeEach(() => { jest.useFakeTimers(); onPick.mockClear(); mockReduced = false })
afterEach(() => { jest.useRealTimers() })

it('asks in a heading and takes the last answer after the hop', async () => {
  await render(page('Why?'))
  expect(screen.getByRole('heading', { name: 'Why?' })).toBeTruthy()
  await tap('One')
  await tap('Two')
  expect(onPick).not.toHaveBeenCalled()
  await wait()
  expect(onPick.mock.calls).toEqual([['b']])
})

it('drops an answer still on its way when the page is left', async () => {
  const view = await render(page('Why?'))
  await tap('One')
  await view.rerender(page('How many?'))
  await wait()
  expect(onPick).not.toHaveBeenCalled()
})

it('does not wait under reduced motion', async () => {
  mockReduced = true
  await render(page('Why?'))
  await tap('One')
  expect(onPick).toHaveBeenCalledWith('a')
})
