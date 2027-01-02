import type * as Fixes from './smallFixes'

const mockUpdates = { isEnabled: true, checkForUpdateAsync: jest.fn(), fetchUpdateAsync: jest.fn(), reloadAsync: jest.fn() }
const mockLoaded = jest.fn()
const mockConstants = { executionEnvironment: 'standalone' }
const mockKept: Record<string, string | null> = {}
const mockGet = jest.fn(async (key: string) => mockKept[key] ?? null)
const mockWorkout: { isHydrated: boolean; session: object | null } = { isHydrated: true, session: null }
jest.mock('expo-updates', () => { mockLoaded(); return mockUpdates })
jest.mock('expo-constants', () => ({ __esModule: true, default: mockConstants, ExecutionEnvironment: { StoreClient: 'storeClient', Standalone: 'standalone' } }))
jest.mock('./storage', () => ({ storage: { get: (k: string) => mockGet(k), set: async (k: string, v: string) => { mockKept[k] = v } } }))
jest.mock('./lyftr', () => ({ useWorkoutSession: { getState: () => mockWorkout } }))

const dev = globalThis as unknown as { __DEV__: boolean }
let clock = 1_000_000
// A new start of the app.
const start = (): typeof Fixes => { jest.resetModules(); return require('./smallFixes') as typeof Fixes }
const requests = () => mockUpdates.checkForUpdateAsync.mock.calls.length + mockUpdates.fetchUpdateAsync.mock.calls.length

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(Date, 'now').mockImplementation(() => clock)
  dev.__DEV__ = false
  delete mockKept.small_fixes
  mockConstants.executionEnvironment = 'standalone'
  Object.assign(mockUpdates, { isEnabled: true })
  Object.assign(mockWorkout, { isHydrated: true, session: null })
  mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: true, isRollBackToEmbedded: false })
  mockUpdates.fetchUpdateAsync.mockResolvedValue({ isNew: true })
})
afterEach(() => { dev.__DEV__ = true; jest.restoreAllMocks(); expect(mockUpdates.reloadAsync).not.toHaveBeenCalled() })

it('loads a fix in a store build, on without being asked', async () => {
  const fixes = start()
  expect(fixes.fixesOffered()).toBe(true)
  await fixes.lookForFix()
  expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
})

it('takes a fix back to the version from the store', async () => {
  mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: true })
  await start().lookForFix()
  expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
})

it('loads nothing when there is nothing', async () => {
  mockUpdates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false, isRollBackToEmbedded: false })
  await start().lookForFix()
  expect(mockUpdates.fetchUpdateAsync).not.toHaveBeenCalled()
})

it('makes no request at all when it is switched off, this time and after a new start', async () => {
  const fixes = start()
  await fixes.setFixesWanted(false)
  await fixes.lookForFix()
  await start().lookForFix()
  expect(requests()).toBe(0)
  const again = start()
  await again.setFixesWanted(true)
  await again.lookForFix()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
})

it('asks nothing while the choice cannot be read', async () => {
  mockGet.mockRejectedValueOnce(new Error('locked'))
  await start().lookForFix()
  expect(requests()).toBe(0)
})

it.each([
  ['a build with the tool switched off (the APK on GitHub)', () => { mockUpdates.isEnabled = false }, true],
  ['Expo Go', () => { mockConstants.executionEnvironment = 'storeClient' }, false],
  ['development', () => { dev.__DEV__ = true }, false],
])('makes no request in %s', async (_name, set, loaded) => {
  set()
  const fixes = start()
  expect(fixes.fixesOffered()).toBe(false)
  await fixes.lookForFix()
  expect(requests()).toBe(0)
  expect(mockLoaded).toHaveBeenCalledTimes(loaded ? 1 : 0)
})

it.each([['one is running', { session: {} }], ['the phone has not said yet', { isHydrated: false }]])('leaves a workout alone: %s', async (_name, state) => {
  Object.assign(mockWorkout, state)
  const fixes = start()
  await fixes.lookForFix()
  expect(requests()).toBe(0)
  Object.assign(mockWorkout, { isHydrated: true, session: null })
  await fixes.lookForFix()
  expect(mockUpdates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
})

it('loads nothing for a workout that began while it asked', async () => {
  mockUpdates.checkForUpdateAsync.mockImplementation(async () => { mockWorkout.session = {}; return { isAvailable: true } })
  await start().lookForFix()
  expect(mockUpdates.fetchUpdateAsync).not.toHaveBeenCalled()
})

it('asks again only after some hours, and a failure is nobody\'s problem', async () => {
  mockUpdates.checkForUpdateAsync.mockRejectedValue(new Error('offline'))
  const fixes = start()
  await expect(fixes.lookForFix()).resolves.toBeUndefined()
  await fixes.lookForFix()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  clock += 4 * 60 * 60 * 1000
  await fixes.lookForFix()
  expect(mockUpdates.checkForUpdateAsync).toHaveBeenCalledTimes(2)
})
