// One note at a time: the next one at the next visit, or when the first is answered, and none lost.
import { act, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
// A focus is told of a moment after the screen is up, as on the web.
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => (() => void) | void) => require('react').useEffect(() => {
    let leave: (() => void) | void
    const told = setTimeout(() => { leave = effect() }, 0)
    return () => { clearTimeout(told); leave?.() }
  }, [effect]),
}))

import { ClimbNote, type Note } from './Notes'
import { useGoalStore } from './store'

const note = (id: string): Note => ({ id, node: <Text>{id}</Text> })
const all = [note('safety'), note('question'), note('skip')]
const visit = async (notes: readonly Note[] = all, round = 'a') => {
  const page = await render(<ClimbNote notes={notes} round={round} />)
  const said = ['safety', 'question', 'skip'].filter((id) => screen.queryByText(id))
  await page.unmount()
  return said
}

beforeEach(() => { useGoalStore.setState({ read: null }) })

it('shows one a visit, the most important first, then starts over', async () => {
  expect(await visit()).toEqual(['safety'])
  expect(await visit()).toEqual(['question'])
  expect(await visit()).toEqual(['skip'])
  expect(await visit()).toEqual(['safety'])
  expect(await visit()).toEqual(['question'])
})

it('brings the next as soon as the one shown is answered', async () => {
  useGoalStore.setState({ read: { round: 'a', ids: ['safety'] } })
  const page = await render(<ClimbNote notes={all} round="a" />)
  expect(screen.getByText('question')).toBeTruthy()
  await page.rerender(<ClimbNote notes={[all[0], all[2]]} round="a" />)
  expect(screen.getByText('skip')).toBeTruthy()
  expect(screen.queryByText('safety')).toBeNull()
})

it('starts from the first again with a new session', async () => {
  await visit()
  expect(await visit(all, 'b')).toEqual(['safety'])
})

it('keeps its note through the visit when the focus arrives late', async () => {
  await render(<ClimbNote notes={all} round="a" />)
  await act(() => new Promise((done) => setTimeout(done, 10)))
  expect(screen.getByText('safety')).toBeTruthy()
  expect(screen.queryByText('question')).toBeNull()
})
