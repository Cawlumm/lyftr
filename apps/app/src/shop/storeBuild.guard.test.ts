import { codeOf, offenders, sourcesIn } from '../testing/sourceScan'

// The try page and the pretend store are for development. A release build has neither: each is
// required behind __DEV__ only, which Metro folds to false there.
const TRY_FILES = sourcesIn('src/components/try')

it('only the try route asks for the try page, behind __DEV__', () => {
  expect(TRY_FILES.length).toBeGreaterThan(0)
  expect(offenders([/['"][^'"]*components\/try\//, /['"]\.\.\/try\//])).toEqual(['app/try.tsx'])
  const route = codeOf('app/try.tsx')
  expect(route).toMatch(/__DEV__\s*\?\s*require\('\.\.\/src\/components\/try\/TryScreen'\)/)
  expect(route).not.toMatch(/^import[^\n]*components\/try/m)
})

it('only the try page imports the pretend store; the shop requires it behind __DEV__', () => {
  expect(offenders([/from\s+['"][^'"]*\/fake['"]/], new Set([...TRY_FILES, 'src/testing/freeAccount.ts']))).toEqual([])
  expect(codeOf('src/shop/index.ts')).toMatch(/__DEV__\s*\?\s*\([^\n]*require\('\.\/fake'\)/)
  expect(offenders([/require\(['"][^'"]*\/fake['"]\)/])).toEqual(['src/shop/index.ts'])
})

// "Change this week" is in every build: a server of one's own opens it, also in a browser. Its made-up past is in none.
const FIT_FILES = sourcesIn('src/components/fit')

it('reaches "Change this week" through one door, open in every build', () => {
  expect(FIT_FILES.length).toBeGreaterThan(0)
  expect(offenders([/['"][^'"]*components\/fit(\/[^'"]*)?['"]/, /['"]\.\.\/fit(\/[^'"]*)?['"]/], new Set(FIT_FILES))).toEqual(['src/shop/fit.ts'])
  expect(codeOf('src/shop/fit.ts')).not.toContain('__DEV__')
  // A type is all that is taken without the door.
  expect(codeOf('src/shop/fit.ts')).not.toMatch(/^import\s[^\n]*components\/fit/m)
})

it('keeps the made-up past away from everything that sends', () => {
  const users = FIT_FILES.filter((f) => /pro\/try\//.test(codeOf(f)))
  expect(users).toEqual(['src/components/fit/data.ts'])
  expect(codeOf('src/components/fit/data.ts')).toMatch(/= __DEV__\s*\?\s*\(require\('@lyftr\/shared\/src\/pro\/try\/history'\)/)
  expect(codeOf('src/components/fit/data.ts')).not.toMatch(/^import[^\n]*pro\/try/m)
  // It reads; no file of it writes to the server.
  expect(offenders([/\b\w+API\.(create|update|delete|log|sync|run|start|merge|resolve\w*|upload\w*)\b/, /use\w*Outbox|flushOutbox|editQueues/], new Set(), ['src/components/fit'])).toEqual([])
})

// The goal plans are for the test build too.
const GOAL_FILES = sourcesIn('src/components/goals')

it('reaches the goal plans through one door, shut in a release build without the switch', () => {
  expect(GOAL_FILES.length).toBeGreaterThan(0)
  expect(offenders([/['"][^'"]*components\/goals(\/[^'"]*)?['"]/, /['"]\.\.\/goals(\/(?!\.)[^'"]*)?['"]/], new Set(GOAL_FILES))).toEqual(['src/shop/goals.ts'])
  expect(codeOf('src/shop/goals.ts')).toMatch(/= __DEV__ \|\| process\.env\.EXPO_PUBLIC_TRY_GOALS === '1'\s*\?\s*\(require\('\.\.\/components\/goals'\)/)
  expect(codeOf('src/shop/goals.ts')).not.toMatch(/^import\s[^\n]*components\/goals/m)
  // The paid rules are asked for by the two parts of Pro and nothing else.
  expect(offenders([/shared\/src\/pro\//], new Set([...FIT_FILES, ...GOAL_FILES]))).toEqual([])
})

it('reads the catalogue\'s steps in one place, which keeps them off a phone', () => {
  // The form reads a person's own; startProgramDay carries them into a workout and draws nothing.
  expect(offenders([/\bexerciseSteps\b/])).toEqual(['src/components/workouts/CustomExerciseForm.tsx', 'src/components/workouts/writtenSteps.ts', 'src/lib/startProgramDay.ts'])
})

it('keeps the goal plans from writing anything but its exercises', () => {
  // A session is an ordinary workout in the workout store; only the moves are made on the server.
  expect(offenders([/\b(?!exerciseAPI\.create)\w+API\.(create|update|delete|log|sync|run|start|merge|resolve\w*|upload\w*)\b/], new Set(), ['src/components/goals'])).toEqual([])
})

it('knows the notification library in one place, and asks for no push', () => {
  expect(offenders([/from\s+['"]expo-notifications['"]/, /require\(['"]expo-notifications['"]\)/])).toEqual(['src/lib/notifications.ts'])
  // The library's own handler is taken off and none of ours is set (lib/notifications).
  expect(offenders([/setNotificationHandler\((?!null\))/])).toEqual([])
  expect(codeOf('src/lib/notifications.ts')).toContain('setNotificationHandler(null)')
  // Scheduled on the phone only: no token, and no push entitlement in any build.
  expect(offenders([/getExpoPushTokenAsync|getDevicePushTokenAsync|subscribeToTopicAsync|registerTaskAsync/])).toEqual([])
  expect(codeOf('app.json')).toContain('["expo-notifications", { "enableRemoteNotifications": false }]')
  // The reminder starts through the goal plans' door, which a release build has shut.
  expect(codeOf('app/_layout.tsx')).toMatch(/import \{ useReminders \} from '\.\.\/src\/shop\/goals'/)
})

// The real store (docs/guides/pro-shop.md).
it('reads the store keys in one place, the test one only behind __DEV__', () => {
  expect(offenders([/EXPO_PUBLIC_REVENUECAT/])).toEqual(['src/shop/keys.ts'])
  const keys = codeOf('src/shop/keys.ts')
  expect(keys.match(/EXPO_PUBLIC_REVENUECAT_TEST_KEY/g)).toHaveLength(1)
  expect(keys).toMatch(/__DEV__ \? process\.env\.EXPO_PUBLIC_REVENUECAT_TEST_KEY : undefined/)
})

it('knows the store library in one place, and loads it only with a key', () => {
  expect(offenders([/from\s+['"]react-native-purchases['"]/, /require\(['"]react-native-purchases['"]\)/])).toEqual(['src/shop/revenuecat.ts'])
  expect(offenders([/from\s+['"][^'"]*\/revenuecat['"]/])).toEqual([])
  expect(codeOf('src/shop/index.ts')).toMatch(/key\s*\?\s*\([^\n]*require\('\.\/revenuecat'\)/)
  expect(codeOf('package.json')).not.toContain('react-native-purchases-ui')
})

it('tells the store the shop_id and nothing else about anybody', () => {
  // Signed out, the library would make a customer of its own with no account behind it.
  expect(offenders([/Purchases\.logOut\b|RCAnonymousID/])).toEqual([])
  expect(offenders([/Purchases\.(setAttributes|setEmail|setPhoneNumber|setDisplayName|setPushToken|collectDeviceIdentifiers|enableAdServicesAttributionTokenCollection|set\w+ID)\b/])).toEqual([])
})

it('links the store library into no Android build, and bundles none there or on the web', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const native = require('../../react-native.config.js') as { dependencies: Record<string, { platforms: Record<string, unknown> }> }
  expect(native.dependencies['react-native-purchases'].platforms).toEqual({ android: null })
  for (const file of ['src/shop/revenuecat.android.ts', 'src/shop/revenuecat.web.ts']) {
    expect(codeOf(file).trim()).toBe("export { revenueCat } from './noStore'")
  }
  expect(codeOf('src/shop/noStore.ts')).not.toContain('import')
})
