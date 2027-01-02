import type { ComponentProps } from 'react'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { i18n } from '@lyftr/shared'
import { useFinished } from '../../lib/finished'
import { useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { NAV_TABS, navTabFor } from '../../lib/navTabs'
import { resetTabToRoot } from '../../lib/tabStacks'
import { TAB_MOTION } from '../../theme/lyftrMotion'
import { TabBar, useBarPlacement } from './TabBar'

let mockPath = '/'
jest.mock('react-native-reanimated', () => {
  const real = jest.requireActual('react-native-reanimated')
  return new Proxy(real, { get: (r, k) => (k === 'withSpring' ? mockSpring : r[k]) })
})
const mockSpring = jest.fn((to: number, _spring?: object) => to)
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() }, usePathname: () => mockPath }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

const ROUTES = ['index', 'programs', 'workouts', 'nutrition', 'progress', 'weight', 'settings']
const routes = ROUTES.map((name) => ({ key: name, name }))
const navigateToTab = jest.fn()
const dispatch = jest.fn()
const emit = jest.fn(() => ({ defaultPrevented: false }))
const placement = { mode: 'floating', height: 62, gap: 10, inset: 80 } as const

// What the bar reads of the navigator's props, and no more.
const bar = (focused: string, all: object[] = routes) => {
  const props = {
    state: { index: ROUTES.indexOf(focused), routes: all },
    descriptors: Object.fromEntries(routes.map((r) => [r.key, { navigation: { dispatch } }])),
    emitter: { emit }, navigateToTab, placement,
  } as unknown as ComponentProps<typeof TabBar>
  return <TabBar {...props} />
}

beforeEach(async () => {
  jest.clearAllMocks()
  mockPath = '/'
  await i18n.changeLanguage('en')
})
afterEach(async () => { await act(async () => { useWorkoutSession.setState({ session: null }) }) })

const button = (name: string) => screen.getByRole('tab', { name })

it('has four buttons, and every folder but settings lights one', async () => {
  await render(bar('index'))
  for (const name of ['Home', 'Train', 'Food', 'Progress']) expect(button(name)).toBeTruthy()
  expect(NAV_TABS).toHaveLength(4)
  expect(ROUTES.map((r) => navTabFor(r)?.key)).toEqual(['home', 'train', 'train', 'food', 'progress', 'progress', undefined])
})

it('marks Train on either of its folders', async () => {
  await render(bar('workouts'))
  expect(button('Train').props.accessibilityState).toEqual({ selected: true })
  expect(button('Home').props.accessibilityState).toEqual({ selected: false })
})

it('returns to the folder of a button that was on screen last', async () => {
  const view = await render(bar('workouts'))
  await view.rerender(bar('index'))
  await fireEvent.press(button('Train'))
  expect(navigateToTab).toHaveBeenLastCalledWith('workouts')
})

it('opens Training, not the Body weight page it was last on, when weight is hidden', async () => {
  const view = await render(bar('weight'))
  await act(async () => { useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_hidden: true } })) })
  await view.rerender(bar('settings'))
  await fireEvent.press(button('Progress'))
  expect(navigateToTab).toHaveBeenLastCalledWith('progress')
  await act(async () => { useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_hidden: false } })) })
})

it('pressed while lit on the other folder, goes back to the first page', async () => {
  await render(bar('workouts'))
  await fireEvent.press(button('Train'))
  expect(dispatch.mock.calls).toEqual([[resetTabToRoot('workouts')], [resetTabToRoot('programs')]])
  expect(navigateToTab).toHaveBeenLastCalledWith('programs')
})

it('but leaves an open form where it is', async () => {
  const withForm = routes.map((r) => (r.name === 'workouts' ? { ...r, state: { routes: [{ name: 'index' }, { name: '[id]/edit' }] } } : r))
  await render(bar('workouts', withForm))
  await fireEvent.press(button('Train'))
  expect(dispatch.mock.calls).toEqual([[resetTabToRoot('programs')]])
})

it('pressed while on the first page\'s own folder, only tells the stack to pop', async () => {
  await render(bar('programs'))
  await fireEvent.press(button('Train'))
  expect(emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'programs', canPreventDefault: true })
  expect(navigateToTab).not.toHaveBeenCalled()
  expect(dispatch).not.toHaveBeenCalled()
})

it('shows a running workout as a plate, everywhere but Home', async () => {
  await act(async () => {
    useWorkoutSession.setState({ session: { name: 'Push A', started_at: new Date().toISOString(), tz_offset_minutes: 0, exercises: [] } })
  })
  const view = await render(bar('index'))
  expect(screen.queryByTestId('live-workout')).toBeNull()
  mockPath = '/nutrition'
  await view.rerender(bar('nutrition'))
  // The round plate holds a few letters: a word that fits, not a name cut off.
  expect(screen.getByText('Workout')).toBeTruthy()
  expect(screen.queryByText('Push A')).toBeNull()
  await fireEvent.press(screen.getByRole('button', { name: /^Back to Push A, \d/ }))
  expect(router.navigate).toHaveBeenLastCalledWith('/workouts/active')
})

// The boards have no bar under a running workout; it is back the moment the workout is left.
it('takes the bar away under a running workout, and only there', async () => {
  useWorkoutSession.getState().startSession('Day', [])
  mockPath = '/workouts/active'
  const at = await renderHook(() => useBarPlacement())
  expect(at.result.current).toMatchObject({ mode: 'hidden', inset: 0 })
  mockPath = '/workouts'
  await at.rerender(undefined)
  expect(at.result.current.mode).toBe('floating')
  mockPath = '/workouts/active'
  await act(async () => useWorkoutSession.getState().cancelSession())
  await at.rerender(undefined)
  expect(at.result.current.mode).toBe('floating')
})

// Left by Done, not by a button: the mark is under Home already when the finish page moves away.
it('slides the mark to a pressed button, and has it there at once after a finished workout', async () => {
  const slides = mockSpring
  const view = await render(bar('nutrition'))
  await fireEvent(button('Food').parent!, 'layout', { nativeEvent: { layout: { width: 400 } } })
  await view.rerender(bar('workouts'))
  expect(slides).toHaveBeenLastCalledWith(100, TAB_MOTION.marker)
  slides.mockClear()
  await act(async () => useFinished.setState({ finish: {} as never }))
  await view.rerender(bar('index'))
  await act(async () => useFinished.getState().clear())
  expect(slides).not.toHaveBeenCalledWith(0, TAB_MOTION.marker)
  await view.rerender(bar('nutrition'))
  expect(slides).toHaveBeenLastCalledWith(200, TAB_MOTION.marker)
})
