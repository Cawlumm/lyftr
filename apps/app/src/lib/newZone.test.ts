import { existsSync } from 'fs'
import { join } from 'path'
import { TextInput } from 'react-native'

let mockZone = 'America/New_York'
const mockReload = jest.fn(async () => {})
const mockReread = jest.fn()
const mockWorkout = { session: null as object | null, isHydrated: true }
let mockCover = false
let mockIn = true
jest.mock('expo', () => ({ reloadAppAsync: () => mockReload() }))
jest.mock('expo-localization', () => ({ getCalendars: () => [{ timeZone: mockZone }] }))
jest.mock('./storage', () => ({ storage: { get: async () => null } }))
jest.mock('./lyftr', () => ({
  useWorkoutSession: { getState: () => mockWorkout },
  useSettingsStore: { getState: () => ({ loaded: true, reread: mockReread }) },
}))
jest.mock('./outboxTriggers', () => ({ isForeground: () => mockIn }))
jest.mock('../components/mascot/covered', () => ({ anyCover: () => mockCover }))

import type { NavState } from './newZone'

// The navigator's own shape: a frame, the tabs, a stack in each tab that was opened.
const at = (...open: [string, ...string[]][]): NavState => ({ routes: [{ name: '__root', state: { routes: [
  { name: '(tabs)', state: { routes: [{ name: 'index' }, ...open.map(([tab, ...pages]) => ({ name: tab, state: { routes: pages.map((name) => ({ name })) } }))] } },
] } }] })
const finish: NavState = { routes: [{ name: '__root', state: { routes: [...(at().routes[0].state as NavState).routes, { name: 'workout-done' }] } }] }

let zone: typeof import('./newZone')
let underWay: typeof import('@lyftr/shared').underWay
let page: NavState
// The JavaScript starting: what the module holds is new, the phone is as it was.
const start = () => jest.isolateModules(() => { zone = require('./newZone'); underWay = require('@lyftr/shared').underWay })
const front = async (ms = 5000) => { zone.lookAtZone(() => page); await jest.advanceTimersByTimeAsync(ms) }
const go = async (to: NavState) => { page = to; zone.pageLeft(() => page); await jest.advanceTimersByTimeAsync(5000) }

beforeEach(() => {
  jest.useFakeTimers()
  mockReload.mockClear(); mockReread.mockClear()
  mockZone = 'America/New_York'; mockCover = false; mockIn = true
  mockWorkout.session = null; mockWorkout.isHydrated = true
  page = at(['workouts', 'index'], ['programs', 'index', '[id]'])
  start()
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks() })

it('loads the JavaScript again once in another zone, and not again after that', async () => {
  await front()
  expect(mockReload).not.toHaveBeenCalled()
  mockZone = 'Asia/Tokyo'
  await front()
  await front()
  expect(mockReload).toHaveBeenCalledTimes(1)
  start()
  await front()
  await front()
  expect(mockReload).toHaveBeenCalledTimes(1)
  mockZone = 'America/New_York'
  await front()
  expect(mockReload).toHaveBeenCalledTimes(2)
})

it('waits for the end of a workout and of its finish page, then goes by itself', async () => {
  mockZone = 'Asia/Tokyo'
  mockWorkout.session = {}
  await front()
  await go(at(['workouts', 'index', 'active']))
  // The server hears of the zone meanwhile, once.
  await front()
  expect(mockReread).toHaveBeenCalledTimes(1)
  mockWorkout.session = null
  await go(finish)
  await front()
  expect(mockReload).not.toHaveBeenCalled()
  // The tab lets go of the ended workout's page only after the finish page has gone.
  await go(at(['workouts', 'active']))
  expect(mockReload).toHaveBeenCalledTimes(1)
})

it('a finish page that comes up after the workout has gone is still waited for', async () => {
  mockZone = 'Asia/Tokyo'
  mockWorkout.session = {}
  await front()
  mockWorkout.session = null
  page = at(['workouts', 'index'])
  zone.pageLeft(() => page)
  await jest.advanceTimersByTimeAsync(300)
  await go(finish)
  expect(mockReload).not.toHaveBeenCalled()
  await go(at())
  expect(mockReload).toHaveBeenCalledTimes(1)
})

it.each([
  ['a form', () => { page = at(['weight', 'index', '[id]']) }],
  ['a form left open in a tab behind', () => { page = at(['programs', 'index', 'new'], ['progress', 'index']) }],
  ['a sheet', () => { mockCover = true }],
  ['a field in use', () => { jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({} as never) }],
  ['a workout not read from the phone yet', () => { mockWorkout.isHydrated = false }],
])('not with %s; the next time the app comes to the front', async (_, open) => {
  mockZone = 'Asia/Tokyo'
  open()
  await front()
  await go(page)
  expect(mockReload).not.toHaveBeenCalled()
  page = at(); mockCover = false; mockWorkout.isHydrated = true; jest.restoreAllMocks()
  await go(page)
  expect(mockReload).not.toHaveBeenCalled()
  await front()
  expect(mockReload).toHaveBeenCalledTimes(1)
})

it('not before what is under way has ended, and not long after coming to the front', async () => {
  mockZone = 'Asia/Tokyo'
  let end = () => {}
  void underWay(new Promise<void>((resolve) => { end = resolve }))
  await front(8000)
  expect(mockReload).not.toHaveBeenCalled()
  end()
  await jest.advanceTimersByTimeAsync(3000)
  expect(mockReload).toHaveBeenCalledTimes(1)

  start()
  mockZone = 'Europe/Berlin'
  void underWay(new Promise<void>((resolve) => { end = resolve }))
  await front(20_000)
  end()
  await jest.advanceTimersByTimeAsync(20_000)
  expect(mockReload).toHaveBeenCalledTimes(1)
})

it('a workout begun while it waits stops it, and so does leaving the app', async () => {
  mockZone = 'Asia/Tokyo'
  await front(500)
  mockWorkout.session = {}
  await jest.advanceTimersByTimeAsync(5000)
  mockWorkout.session = null
  await front(500)
  mockIn = false
  await jest.advanceTimersByTimeAsync(5000)
  expect(mockReload).not.toHaveBeenCalled()
})

it('back in the first zone after a workout elsewhere, the clock is still made new', async () => {
  mockZone = 'Asia/Tokyo'
  mockWorkout.session = {}
  await front()
  mockZone = 'America/New_York'
  mockWorkout.session = null
  await front()
  expect(mockReload).toHaveBeenCalledTimes(1)
})

it('every page it may close is there', () => {
  const app = join(__dirname, '../../app')
  expect([...zone.ONLY_SHOW].filter((p) => !existsSync(join(app, p)) && !existsSync(join(app, `${p}.tsx`)))).toEqual([])
})
