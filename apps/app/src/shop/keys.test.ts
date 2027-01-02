// Which key a run may use, and which a store build may hold.
import { Platform } from 'react-native'

let mockEnvironment = 'bare'
jest.mock('expo-constants', () => ({ __esModule: true, default: { get executionEnvironment() { return mockEnvironment } }, ExecutionEnvironment: { StoreClient: 'storeClient' } }))

import { storeKey } from './keys'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const appConfig = require('../../app.config.js') as (args: { config: object }) => object

const dev = (on: boolean) => { (globalThis as unknown as { __DEV__: boolean }).__DEV__ = on }
const set = (env: Record<string, string>) => Object.assign(process.env, env)
const NAMES = ['EXPO_PUBLIC_REVENUECAT_IOS_KEY', 'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY', 'EXPO_PUBLIC_PLAY_STORE', 'EXPO_PUBLIC_PHONE', 'EXPO_PUBLIC_CLOUD_SERVER_URL', 'EXPO_PUBLIC_REVENUECAT_TEST_KEY', 'EAS_BUILD_PROFILE', 'LYFTR_VERSION', 'LYFTR_DEV_SLUG', 'EXPO_PUBLIC_TRY_GOALS']
const os = Platform.OS

beforeEach(() => {
  for (const name of NAMES) delete process.env[name]
  mockEnvironment = 'bare'
  Platform.OS = 'ios'
  dev(true)
})
afterAll(() => { dev(true); Platform.OS = os })

it('has no store without a key', () => {
  expect(storeKey()).toBeNull()
})

it('takes the Test Store key in development, also in Expo Go', () => {
  set({ EXPO_PUBLIC_REVENUECAT_TEST_KEY: 'test_madeup', EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_madeup' })
  expect(storeKey()).toBe('test_madeup')
  mockEnvironment = 'storeClient'
  expect(storeKey()).toBe('test_madeup')
})

it('never gives Expo Go the Apple key', () => {
  set({ EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_madeup' })
  mockEnvironment = 'storeClient'
  expect(storeKey()).toBeNull()
})

it('takes only the Apple key in a release build, and refuses a test key under its name', () => {
  dev(false)
  set({ EXPO_PUBLIC_REVENUECAT_TEST_KEY: 'test_madeup' })
  expect(storeKey()).toBeNull()
  set({ EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'test_madeup' })
  expect(storeKey()).toBeNull()
  set({ EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_madeup' })
  expect(storeKey()).toBe('appl_madeup')
  Platform.OS = 'android'
  expect(storeKey()).toBeNull()
})

it('takes Google\'s key in the build for Google Play only, and refuses a test key under its name', () => {
  dev(false)
  Platform.OS = 'android'
  set({ EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: 'goog_madeup', EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_madeup' })
  expect(storeKey()).toBeNull()
  set({ EXPO_PUBLIC_PLAY_STORE: '1' })
  expect(storeKey()).toBe('goog_madeup')
  mockEnvironment = 'storeClient'
  expect(storeKey()).toBeNull()
  mockEnvironment = 'bare'
  Platform.OS = 'ios'
  expect(storeKey()).toBe('appl_madeup')
  Platform.OS = 'android'
  set({ EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: 'test_madeup' })
  expect(storeKey()).toBeNull()
})

it('has no store on the web', () => {
  set({ EXPO_PUBLIC_REVENUECAT_TEST_KEY: 'test_madeup' })
  Platform.OS = 'web'
  expect(storeKey()).toBeNull()
})

it('stops a production build that holds a test or a secret key, without saying it', () => {
  const build = () => appConfig({ config: { version: '1.0.0' } })
  set({ EAS_BUILD_PROFILE: 'production', LYFTR_VERSION: '1.0.0' })
  expect(build).not.toThrow()
  for (const [name, value] of [['EXPO_PUBLIC_REVENUECAT_TEST_KEY', 'test_hush'], ['EXPO_PUBLIC_REVENUECAT_IOS_KEY', 'test_hush'], ['EXPO_PUBLIC_REVENUECAT_IOS_KEY', 'sk_hush']]) {
    delete process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY
    delete process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
    set({ [name]: value })
    expect(build).toThrow(name)
    expect(build).not.toThrow('hush')
  }
})

const PLAY = { EAS_BUILD_PROFILE: 'play', LYFTR_VERSION: '1.0.0', EXPO_PUBLIC_PLAY_STORE: '1', EXPO_PUBLIC_PHONE: '1', EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local', EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: 'goog_madeup' }

it('makes no build for Google Play without its key, or with another kind of key, and never says it', () => {
  const build = () => appConfig({ config: { version: '1.0.0' } })
  set(PLAY)
  expect(build).not.toThrow()
  for (const key of ['', 'test_hush', 'sk_hush', 'appl_hush']) {
    set({ EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: key })
    expect(build).toThrow('EXPO_PUBLIC_REVENUECAT_ANDROID_KEY')
    expect(build).not.toThrow('hush')
  }
  set({ ...PLAY, EXPO_PUBLIC_REVENUECAT_TEST_KEY: 'test_hush' })
  expect(build).toThrow('EXPO_PUBLIC_REVENUECAT_TEST_KEY')
  expect(build).not.toThrow('hush')
})

it('gives a test server\'s run its own place in Expo Go, and no build ever', () => {
  const config = { version: '1.0.0', slug: 'lyftr', owner: 'me', extra: { router: {}, eas: { projectId: 'p' } } }
  set({ LYFTR_DEV_SLUG: 'lyftr-shop-test' })
  const dev = appConfig({ config }) as typeof config
  expect(dev.slug).toBe('lyftr-shop-test')
  // With a project id Expo Go's storage goes by the project, not by the slug.
  expect(dev.extra).toEqual({ router: {} })
  expect(dev.owner).toBeUndefined()
  for (const profile of ['preview', 'production', 'development']) {
    set({ EAS_BUILD_PROFILE: profile, LYFTR_VERSION: '1.0.0' })
    expect(appConfig({ config })).toMatchObject({ slug: 'lyftr', owner: 'me', extra: { eas: { projectId: 'p' } } })
  }
})

describe('a build that sells Pro holds what Pro is', () => {
  const build = () => appConfig({ config: { version: '1.0.0' } })
  const open = (door: string, path: string) => `export const ${door}: typeof import('${path}') | null = require('${path}') as typeof import('${path}')`
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs') as typeof import('fs')
  const real = fs.readFileSync
  const doors = (files: Record<string, string>) => jest.spyOn(fs, 'readFileSync').mockImplementation(((path: string, ...rest: unknown[]) => {
    const held = Object.entries(files).find(([name]) => String(path).endsWith(name))
    return held ? held[1] : (real as (...a: unknown[]) => unknown)(path, ...rest)
  }) as typeof fs.readFileSync)
  afterEach(() => jest.restoreAllMocks())

  it.each(['production', 'testflight', 'preview'])('lets a %s build sell without the goal plans, which it does not name, and never beside their test switch', (profile) => {
    set({ EAS_BUILD_PROFILE: profile, LYFTR_VERSION: '1.0.0', EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_hush' })
    expect(build).not.toThrow()
    set({ EXPO_PUBLIC_TRY_GOALS: '1' })
    expect(build).toThrow('EXPO_PUBLIC_TRY_GOALS')
    expect(build).not.toThrow('hush')
  })

  it('stops it while Change this week is not in every build', () => {
    set({ EAS_BUILD_PROFILE: 'production', LYFTR_VERSION: '1.0.0', EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_madeup' })
    const fit = open('fit', '../components/fit')
    doors({ 'fit.ts': fit })
    expect(build).not.toThrow()
    for (const shut of [`export const fit = __DEV__ ? require('../components/fit') : null`, `export const fit = null\n// ${fit}`]) {
      jest.restoreAllMocks()
      doors({ 'fit.ts': shut })
      expect(build).toThrow('src/shop/fit.ts')
    }
  })

  it('asks nothing of a build without the key, or of a run that is no build', () => {
    set({ EAS_BUILD_PROFILE: 'production', LYFTR_VERSION: '1.0.0' })
    expect(build).not.toThrow()
    delete process.env.EAS_BUILD_PROFILE
    set({ EXPO_PUBLIC_REVENUECAT_IOS_KEY: 'appl_madeup' })
    expect(build).not.toThrow()
  })
})
