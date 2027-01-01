import { AppState } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { cancelAnimation, withRepeat } from 'react-native-reanimated'
import { i18n } from '@lyftr/shared'
import { ExerciseMotion } from './ExerciseMotion'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return { ...actual, __esModule: true, default: actual.default, withRepeat: jest.fn(actual.withRepeat), cancelAnimation: jest.fn(actual.cancelAnimation) }
})
let mockReduced = false
jest.mock('../../lib/useMotion', () => ({ useMotion: () => require('../../theme/motion').motionFor(mockReduced) }))
let mockBlur: undefined | (() => void)
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => () => void) => { require('react').useEffect(() => { mockBlur = effect() }, [effect]) },
}))

const opacityOf = () => {
  let node = screen.getByTestId('exercise-picture-end', { includeHiddenElements: true }).parent
  while (node) {
    const style = [node.props.style].flat(3).find((s) => s && 'opacity' in s)
    if (style) return style.opacity as number
    node = node.parent
  }
  throw new Error('no opacity')
}
const end = () => screen.queryByTestId('exercise-picture-end', { includeHiddenElements: true })
const loadStart = () => fireEvent(screen.getByTestId('exercise-picture'), 'load')
const loadEnd = () => fireEvent(screen.getByTestId('exercise-picture-end', { includeHiddenElements: true }), 'load')

const show = async (endUrl: string | null = 'https://c.test/end.jpg') =>
  render(<ExerciseMotion source={{ uri: 'https://c.test/start.jpg' }} endUrl={endUrl ?? undefined} onError={jest.fn()} className="h-64 w-full" />)

const loop = withRepeat as jest.Mock
beforeEach(async () => {
  await i18n.changeLanguage('en')
  mockReduced = false
  jest.clearAllMocks()
})

it('asks for the second picture after the first, and moves only when both are in', async () => {
  await show()
  expect(end()).toBeNull()
  await loadStart()
  expect(end()).not.toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
  expect(loop).not.toHaveBeenCalled()
  await loadEnd()
  expect(loop).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Pause the movement' })).toBeTruthy()
})

it('without a second picture is a still: no second image, no control', async () => {
  await show(null)
  await loadStart()
  expect(end()).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

it('a second picture that fails leaves the first, with no control and no error', async () => {
  await show()
  await loadStart()
  await fireEvent(screen.getByTestId('exercise-picture-end', { includeHiddenElements: true }), 'error')
  expect(end()).toBeNull()
  expect(screen.getByTestId('exercise-picture')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  expect(loop).not.toHaveBeenCalled()
})

it('a tap pauses and another resumes', async () => {
  await show()
  await loadStart()
  await loadEnd()
  await fireEvent.press(screen.getByRole('button', { name: 'Pause the movement' }))
  expect(loop).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByRole('button', { name: 'Play the movement' }))
  expect(loop).toHaveBeenCalledTimes(2)
})

it('stops behind another screen', async () => {
  await show()
  await loadStart()
  await loadEnd()
  ;(cancelAnimation as jest.Mock).mockClear()
  await act(async () => mockBlur!())
  expect(cancelAnimation).toHaveBeenCalled()
})

it('stops while the app is in the background and starts again', async () => {
  const listen = jest.spyOn(AppState, 'addEventListener')
  await show()
  await loadStart()
  await loadEnd()
  const change = listen.mock.calls.at(-1)![1] as (s: string) => void
  await act(async () => change('background'))
  expect(loop).toHaveBeenCalledTimes(1)
  await act(async () => change('active'))
  expect(loop).toHaveBeenCalledTimes(2)
})

it('under Reduce Motion nothing moves, and a tap switches between the two stills', async () => {
  mockReduced = true
  await show()
  await loadStart()
  await loadEnd()
  expect(loop).not.toHaveBeenCalled()
  expect(opacityOf()).toBe(0)
  await fireEvent.press(screen.getByRole('button', { name: 'Show the end position' }))
  expect(screen.getByText('2/2')).toBeTruthy()
  expect(opacityOf()).toBe(1)
  await fireEvent.press(screen.getByRole('button', { name: 'Show the start position' }))
  expect(loop).not.toHaveBeenCalled()
})

it("leaves a person's own photo its colours, and puts the catalogue's picture in the sky's", async () => {
  const blend = () => [screen.getByTestId('exercise-picture-box').props.style].flat().find((s) => s?.mixBlendMode)
  const { rerender } = await render(<ExerciseMotion sky source={{ uri: 'https://c.test/start.jpg' }} onError={jest.fn()} className="h-64" />)
  expect(blend()).toBeTruthy()
  await rerender(<ExerciseMotion sky own source={{ uri: 'file:///mine.jpg' }} onError={jest.fn()} className="h-64" />)
  expect(blend()).toBeUndefined()
})
