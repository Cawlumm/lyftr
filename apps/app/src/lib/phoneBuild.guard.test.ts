// A store build of the app on the phone without the hosted service's address has no accounts and
// no backup, and nothing on screen would say that it was a mistake (app.config.js).
const appConfig = require('../../app.config.js') as (arg: { config: object }) => object

const app = require('../../app.json') as { expo: { ios: { bundleIdentifier: string } } }
const eas = require('../../eas.json') as object

import { codeOf, sourcesIn } from '../testing/sourceScan'

const TEST_SWITCHES = [
  'EXPO_PUBLIC_ASSISTANT_TEST', 'EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE', 'EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE_SERVER',
  'EXPO_PUBLIC_REMINDER_PREVIEW', 'EXPO_PUBLIC_REST_ALERT_PREVIEW', 'EXPO_PUBLIC_TRY_GOALS',
]
const IOS_VALUES = {
  EXPO_PUBLIC_PHONE: '1', EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local', EXPO_PUBLIC_APPLE_SIGN_IN: '1',
  EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: 'madeup.apps.googleusercontent.com',
}
const PLAY_VALUES = {
  EXPO_PUBLIC_PLAY_STORE: '1', EXPO_PUBLIC_PHONE: '1', EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local',
  EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: 'goog_madeup',
}
const SET = [...TEST_SWITCHES, ...Object.keys(IOS_VALUES), ...Object.keys(PLAY_VALUES), 'EXPO_PUBLIC_REVENUECAT_IOS_KEY', 'LYFTR_WITHOUT_PRO', 'EAS_BUILD_PLATFORM', 'EAS_BUILD_PROFILE', 'LYFTR_VERSION', 'LYFTR_PHONE_WITHOUT_ACCOUNTS']
// Put back key by key: babel reads EXPO_PUBLIC_ values from the object it first saw.
const before = SET.map((key) => [key, process.env[key]] as const)
afterEach(() => { for (const [key, value] of before) { if (value === undefined) delete process.env[key]; else process.env[key] = value } })
const build = (env: Record<string, string>) => {
  for (const key of SET) delete process.env[key]
  Object.assign(process.env, { EAS_BUILD_PROFILE: 'production', LYFTR_VERSION: '1.0.0' }, env)
  return () => appConfig({ config: { version: '0.0.0-dev' } })
}

it.each([undefined, '', 'http://cloud.lyftr.local', 'cloud.lyftr.local', 'https://'])('fails a production phone build with the address %s', (url) => {
  expect(build({ EXPO_PUBLIC_PHONE: '1', ...(url !== undefined && { EXPO_PUBLIC_CLOUD_SERVER_URL: url }) })).toThrow('EXPO_PUBLIC_CLOUD_SERVER_URL')
})

it.each([
  ['with the https address', { EXPO_PUBLIC_PHONE: '1', EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local' }],
  ['said to be without accounts', { EXPO_PUBLIC_PHONE: '1', LYFTR_PHONE_WITHOUT_ACCOUNTS: '1' }],
  ['with the phone switch off', {}],
  ['of another profile', { EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_PHONE: '1' }],
] as [string, Record<string, string>][])('builds %s', (_name, env) => {
  expect(build(env)).not.toThrow()
})

it.each(Object.keys(IOS_VALUES))('names %s when an App Store build goes without it', (name) => {
  const all = { ...IOS_VALUES, EAS_BUILD_PLATFORM: 'ios', LYFTR_WITHOUT_PRO: '1' }
  expect(build(all)).not.toThrow()
  expect(build({ ...all, [name]: '' })).toThrow(name)
})
it('names all that an App Store build is missing at once, the shop key too', () => {
  expect(build({ EAS_BUILD_PLATFORM: 'ios' })).toThrow(/PHONE=1, .*SERVER_URL, .*GOOGLE_IOS_CLIENT_ID, .*APPLE_SIGN_IN=1, .*REVENUECAT_IOS_KEY/)
  expect(build({ ...IOS_VALUES, EAS_BUILD_PLATFORM: 'ios' })).toThrow('EXPO_PUBLIC_REVENUECAT_IOS_KEY')
  expect(build({ EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_PHONE: '1', LYFTR_PHONE_WITHOUT_ACCOUNTS: '1' })).not.toThrow()
})

const play = (env: Record<string, string> = {}) => build({ EAS_BUILD_PROFILE: 'play', EAS_BUILD_PLATFORM: 'android', ...PLAY_VALUES, ...env })
it.each(Object.keys(PLAY_VALUES))('names %s when a Google Play build goes without it', (name) => {
  expect(play()).not.toThrow()
  expect(play({ [name]: '' })).toThrow(name)
})
it('lets no Google Play build out as the app for a server of one\'s own, or without its shop', () => {
  expect(build({ EAS_BUILD_PROFILE: 'play' })).toThrow(/PLAY_STORE=1, .*PHONE=1, .*SERVER_URL.*, .*REVENUECAT_ANDROID_KEY/)
  expect(play({ EXPO_PUBLIC_CLOUD_SERVER_URL: 'http://cloud.lyftr.local' })).toThrow('EXPO_PUBLIC_CLOUD_SERVER_URL')
  expect(play({ EXPO_PUBLIC_PHONE: '', LYFTR_PHONE_WITHOUT_ACCOUNTS: '1', LYFTR_WITHOUT_PRO: '1' })).toThrow('EXPO_PUBLIC_PHONE')
  // The store build before there were two kinds.
  expect(build({ EAS_BUILD_PLATFORM: 'android' })).toThrow('use play')
  expect(play({ EAS_BUILD_PLATFORM: 'ios' })).toThrow('use production')
})
it.each(['preview', 'production', 'testflight'])('gives no %s build the switch of Google Play', (profile) => {
  expect(build({ EAS_BUILD_PROFILE: profile, EXPO_PUBLIC_PLAY_STORE: '1' })).toThrow('EXPO_PUBLIC_PLAY_STORE')
})
it('asks for the exact alarm, and for a start that keeps a purchase, in the Google Play build alone', () => {
  type Config = { android?: { permissions?: string[] }; plugins: unknown[] }
  const of = (make: () => object) => make() as Config
  const exact = 'android.permission.SCHEDULE_EXACT_ALARM'
  expect(of(play()).android?.permissions).toEqual([exact])
  expect(of(play()).plugins).toContain('./plugins/withPlayPurchases')
  const github = of(build({ EAS_BUILD_PROFILE: 'preview' }))
  expect(JSON.stringify(github)).not.toMatch(/EXACT_ALARM|withPlayPurchases/)
  // Google keeps this one for alarm, timer and calendar apps.
  expect(codeOf('app.json') + JSON.stringify(of(play()))).not.toContain('USE_EXACT_ALARM')
})
it.each(['production', 'testflight', 'play'])('stops a %s build without a version', (profile) => {
  expect(build({ EAS_BUILD_PROFILE: profile, LYFTR_VERSION: '' })).toThrow('LYFTR_VERSION')
})
// Apple holds the iPhone id for good after the first upload. The repo is public: values live at Expo.
it('has the iPhone\'s id, and no address, client id or store number in the build files', () => {
  expect(app.expo.ios.bundleIdentifier).toBe('com.yellowstapler.workout')
  expect(JSON.stringify(eas)).not.toMatch(/https?:|googleusercontent|\d{6,}|appl_|goog_/)
})

it.each(TEST_SWITCHES)('keeps the test switch %s out of a production build, and lets a test build have it', (name) => {
  expect(build({ [name]: '1' })).toThrow(name)
  expect(play({ [name]: '1' })).toThrow(name)
  expect(build({ [name]: '1', EAS_BUILD_PROFILE: 'testflight' })).not.toThrow()
})

// A new public value is either for people or for tests: added here, and to app.config.js when it is a test's.
it('knows every public value the app reads', () => {
  const read = [...sourcesIn('src'), ...sourcesIn('app')].filter((p) => !p.startsWith('src/testing/'))
    .flatMap((p) => [...codeOf(p).matchAll(/\bEXPO_PUBLIC_[A-Z_]+/g)].map((m) => m[0]))
  expect([...new Set([...read, 'EXPO_PUBLIC_ASSISTANT_TEST'])].sort()).toEqual([
    'EXPO_PUBLIC_APPLE_SIGN_IN', 'EXPO_PUBLIC_CLOUD_SERVER_URL', 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID', 'EXPO_PUBLIC_PHONE', 'EXPO_PUBLIC_PLAY_STORE',
    // The test key has a rule of its own (shop/keys.test.ts).
    'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY', 'EXPO_PUBLIC_REVENUECAT_IOS_KEY', 'EXPO_PUBLIC_REVENUECAT_TEST_KEY',
    ...TEST_SWITCHES,
  ].sort())
})
