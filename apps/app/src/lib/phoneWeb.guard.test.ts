import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { codeOf, offenders, sourcesIn } from '../testing/sourceScan'

// What can only show on the phone costs the web bundle nothing: Metro takes the `.web.tsx` beside
// each of these there, which does nothing and names no module (apps/app/perf-budget.json).
const PHONE_ONLY = [
  'src/components/auth/PhoneEntry.tsx',
  'src/components/dashboard/SampleLine.tsx',
  'src/components/onboarding/HowItWorks.tsx',
  'src/components/dashboard/BackupReminder.tsx',
  'src/components/settings/PhoneData.tsx',
  'src/components/settings/BackupScreen.tsx',
  'src/components/account/AccountPages.tsx', 'src/components/auth/AccountEntry.tsx',
  'src/lib/phoneQueuedWords.ts', 'src/lib/received.ts', 'src/lib/newZone.ts', 'src/lib/usePhoneSync.ts',
  'src/components/settings/SmallFixesRow.tsx', 'src/lib/useSmallFixes.ts',
]
// Loaded only by the files above, so they need no twin of their own.
const PHONE_HELPERS = [
  'src/components/onboarding/numbersFrom.ts',
  'src/components/auth/WelcomeBackSheet.tsx', 'src/components/auth/startFailure.ts',
  'src/components/backup/useLoadBackup.tsx', 'src/lib/backupFiles.ts',
  'src/components/settings/BackedUpLine.tsx', 'src/components/settings/useSaveCopy.ts', 'src/lib/phoneAccount.ts', 'src/lib/hostedAccount.ts',
  'src/components/account/AccountState.tsx', 'src/components/account/EmailField.tsx',
  'src/components/account/AccountForm.tsx', 'src/components/account/useAccountForm.tsx',
  'src/components/account/SocialButtons.tsx', 'src/components/account/AppleLeftSheet.tsx', 'src/components/account/AppleButton.tsx', 'src/components/account/AppleButton.ios.tsx',
  'src/components/account/useSocial.tsx', 'src/components/account/useProof.ts', 'src/lib/socialSignIn.ts', 'src/lib/socialSignIn.ios.ts',
  'src/components/account/SignOutSheet.tsx', 'src/lib/leavePhone.ts', 'src/lib/smallFixes.ts',
]

const exported = (path: string) => [...codeOf(path).matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1])

it.each(PHONE_ONLY)('%s has an empty web twin with the same names', (path) => {
  const web = path.replace(/\.(tsx?)$/, '.web.$1')
  expect(existsSync(join(__dirname, '..', '..', web))).toBe(true)
  expect(exported(web)).toEqual(exported(path))
  expect(codeOf(web)).not.toMatch(/\bimport\b|\brequire\b|\bfrom\s+['"]|<[A-Za-z]/)
})

// A name with its extension would take the phone's file on the web as well.
it('nobody names one of them with an extension', () => {
  const names = [...PHONE_ONLY.map((p) => p.split('/').pop()!.replace(/\.tsx?$/, '')), 'phoneWords'].join('|')
  expect(offenders([new RegExp(`(from|import|require)\\s*\\(?\\s*['"][^'"]*\\b(${names})\\.(tsx?|jsx?)['"]`)], new Set(), ['src', 'app', '../../packages/shared/src'])).toEqual([])
})

// The phone's words are a catalogue of their own (locales/phoneWords), which the web never loads. CI
// greps the export for the marker it carries (phoneBundle.guard.test.ts).
const i18nDir = '../../packages/shared/src/i18n'
const catalogue = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(__dirname, '..', '..', i18nDir, 'locales', file), 'utf8'))
const keysOf = (node: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(node).flatMap(([k, v]) => (v && typeof v === 'object'
    ? keysOf(v as Record<string, unknown>, `${prefix}${k}.`) : [prefix + k]))

it.each(['en', 'es'])('%s: the phone catalogue carries the marker CI looks for', (language) => {
  expect(catalogue(`phoneWords/${language}.json`).phoneWordsMarker).toBe('lyftr-phone-only')
})

it('only phoneWords names the phone catalogue, and its web twin loads nothing', () => {
  expect(offenders([/locales\/phoneWords\/\w+\.json['"]/], new Set(), ['src', 'app', '../../packages/shared/src'])
    .filter((p) => !p.endsWith('/i18n/phoneWords.ts') && !p.endsWith('/i18n/index.ts'))).toEqual([])
  // index names it for the key types only, which no bundle carries.
  expect(codeOf(`${i18nDir}/index.ts`).match(/^.*locales\/phoneWords.*$/gm)).toEqual([expect.stringContaining("typeof import('./locales/phoneWords/en.json')")])
  expect(codeOf(`${i18nDir}/phoneWords.web.ts`).match(/^import (?!type ).*$|\brequire\b|\bfrom\b(?! 'i18next')/gm)).toBeNull()
})

it('the main catalogue holds no group of phone words', () => {
  expect(keysOf(catalogue('en.json')).filter((k) => /(^|\.)(phone|back)\./.test(k))).toEqual([])
})

// A key that nothing but phone-only files asks for belongs in the phone catalogue.
it('the phone-only files put no words of their own into the main catalogue', () => {
  const phoneFiles = [...PHONE_ONLY, ...PHONE_HELPERS]
  const others = [...sourcesIn('src'), ...sourcesIn('app'), ...sourcesIn('../../packages/shared/src')]
    .filter((p) => !phoneFiles.includes(p)).map(codeOf).join('\n')
  const main = new Set(keysOf(catalogue('en.json')).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')))
  const misplaced = phoneFiles.flatMap((p) => [...codeOf(p).matchAll(/['"]([a-zA-Z]+(?:\.\w+)+)['"]/g)].map((m) => m[1]))
    .filter((key) => main.has(key) && !others.includes(`'${key}'`))
  expect(misplaced).toEqual([])
})

// The web has none of these words, so a screen it loads would show the raw key there. Each entry
// must sit behind a phone condition; a new one is added here by hand.
const PHONE_WORDS_IN_SHARED_FILES = {
  '../../packages/shared/src/client.ts': ['errors.phone.failed'],
  'app/(tabs)/settings/index.tsx': ['onboarding.plan.howItWorks', 'settings.phone.noName', 'settings.phone.since'],
  'app/(tabs)/settings/name.tsx': ['settings.phone.nameHint'],
  'app/(tabs)/settings/server.tsx': ['settings.phone.connect'],
  'src/components/stack/WeeksLine.tsx': ['stack.weeks.inARow', 'stack.weeks.spare', 'stack.weeks.toSpare'],
  'src/components/auth/WelcomeScreen.tsx': ['account.keepLine', 'auth.welcome.phoneBackLine', 'auth.welcome.phoneLine', 'auth.welcome.phoneTitle'],
  'src/components/dashboard/Rack.tsx': ['home.rack.doneUnsaved'],
  'src/components/food/AddFood.tsx': ['food.phone.searchAll'],
  'src/components/food/PhotoCredit.tsx': ['food.phone.credit'],
  'src/components/food/TargetsSheet.tsx': ['food.phone.noTarget'],
  'src/components/settings/CreditsScreen.tsx': ['settings.credits.exercises.onPhone'],
  'src/components/settings/DeveloperSettingsGroup.tsx': ['settings.phone.replayDetail'],
  'src/components/onboarding/FirstWorkoutStep.tsx': ['onboarding.plan.howItWorks'],
  'src/components/stack/WeekRow.tsx': ['home.rack.doneUnsaved'],
  'src/lib/pendingUploads.ts': ['outbox.phoneReason', 'outbox.phoneRejectedFood', 'outbox.phoneRejectedWeight', 'outbox.phoneRejectedWorkout'],
  'src/lib/starterPlanFailure.ts': ['errors.phone.noPlan'],
}

it('files the web loads ask for no phone word but these', () => {
  const phone = new Set(keysOf(catalogue('phoneWords/en.json')).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')))
  const skipped = [...PHONE_ONLY, ...PHONE_HELPERS]
  const used = Object.fromEntries([...sourcesIn('src'), ...sourcesIn('app'), ...sourcesIn('../../packages/shared/src')]
    .filter((p) => !skipped.includes(p))
    .map((p) => [p, [...new Set([...codeOf(p).matchAll(/['"`]([a-zA-Z]+(?:\.\w+)+)['"`]/g)].map((m) => m[1]).filter((k) => phone.has(k)))].sort()] as const)
    .filter(([, keys]) => keys.length))
  expect(used).toEqual(PHONE_WORDS_IN_SHARED_FILES)
})
