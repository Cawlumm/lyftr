import { execFileSync } from 'child_process'
import { join } from 'path'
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
  // store.ts is the door to it, and nothing asks for that door without a key.
  expect(offenders([/from\s+['"][^'"]*\/revenuecat['"]/])).toEqual(['src/shop/store.ts'])
  expect(offenders([/from\s+['"][^'"]*\/shop\/store['"]/])).toEqual([])
  expect(offenders([/from\s+['"]\.\/store['"]/], new Set(), ['src/shop'])).toEqual([])
  expect(offenders([/require\(['"]\.\/store['"]\)/])).toEqual(['src/shop/index.ts'])
  expect(codeOf('src/shop/index.ts')).toMatch(/key\s*\?\s*\([^\n]*require\('\.\/store'\)/)
  expect(codeOf('package.json')).not.toContain('react-native-purchases-ui')
})

it('tells the store the shop_id and nothing else about anybody', () => {
  // Signed out, the library would make a customer of its own with no account behind it.
  expect(offenders([/Purchases\.logOut\b|RCAnonymousID/])).toEqual([])
  expect(offenders([/Purchases\.(setAttributes|setEmail|setPhoneNumber|setDisplayName|setPushToken|collectDeviceIdentifiers|enableAdServicesAttributionTokenCollection|set\w+ID)\b/])).toEqual([])
})

// Two kinds of Android build, told apart when they are made: Google Play's and the APK on GitHub.
describe('the two Android builds', () => {
  const appDir = join(__dirname, '..', '..')
  // What Gradle is given, by the same command it runs.
  const linked = (play: string) => Object.keys((JSON.parse(execFileSync('node', [require.resolve('expo-modules-autolinking/bin/expo-modules-autolinking.js'), 'react-native-config', '--platform', 'android', '--json'],
    { cwd: appDir, env: { ...process.env, EXPO_PUBLIC_PLAY_STORE: play }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) as { dependencies: object }).dependencies)
  const eas = JSON.parse(codeOf('eas.json')) as { build: Record<string, { env?: Record<string, string>; extends?: string; android?: { buildType?: string } }> }

  it('link Google\'s billing library for Google Play alone', () => {
    const github = linked('')
    // The rest is there: an empty answer would prove nothing.
    expect(github).toContain('react-native-screens')
    expect(github).not.toContain('react-native-purchases')
    expect(linked('1').filter((name) => !github.includes(name))).toEqual(['react-native-purchases'])
  }, 60_000)

  it('take the JavaScript half by the same setting, and the web takes none', () => {
    expect(codeOf('src/shop/store.android.ts')).toMatch(/process\.env\.EXPO_PUBLIC_PLAY_STORE === '1'\s*\?\s*\(require\('\.\/revenuecat'\)/)
    expect(codeOf('src/shop/store.web.ts').trim()).toBe("export { revenueCat } from './noStore'")
    expect(codeOf('src/shop/noStore.ts')).not.toContain('import')
    expect(offenders([/['"]\.\/revenuecat['"]/])).toEqual(['src/shop/store.android.ts', 'src/shop/store.ts'])
  })

  it('are two profiles: the setting is in one of them', () => {
    expect(Object.entries(eas.build).filter(([, p]) => p.env?.EXPO_PUBLIC_PLAY_STORE).map(([name]) => name)).toEqual(['play'])
    expect(eas.build.play).toMatchObject({ extends: 'production', android: { buildType: 'app-bundle' } })
    expect(eas.build.preview.android).toEqual({ buildType: 'apk' })
  })

  it('are looked at once they are made: the APK must not ask for billing, the bundle must', () => {
    expect(codeOf('../../.github/workflows/eas-build.yml')).toMatch(/if echo "\$PERMISSIONS" \| grep -qF com\.android\.vending\.BILLING; then/)
    expect(codeOf('../../.github/workflows/play-submit.yml')).toMatch(/grep -aqF com\.android\.vending\.BILLING/)
  })
})
