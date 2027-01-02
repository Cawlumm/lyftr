import { execFileSync, spawnSync } from 'child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { codeOf, offenders, sourcesIn } from '../testing/sourceScan'

// Who may load fixes over the air, and what a fix may not change (docs/guides/updates.md).
type Config = { runtimeVersion?: unknown; updates: { enabled: boolean; url?: string; checkAutomatically?: string; fallbackToCacheTimeout?: number } }
const appConfig = require('../../app.config.js') as (arg: { config: object }) => Config
const eas = require('../../eas.json') as { build: Record<string, { extends?: string; channel?: string; env?: Record<string, string> }> }
const app = require('../../app.json') as { expo: object }
const { publicValues } = require('../../scripts/fix-parts') as { publicValues: (env: Record<string, string>) => string }

const appDir = join(__dirname, '..', '..')
const envOf = (name: string): Record<string, string> =>
  Object.fromEntries(execFileSync('node', [join(appDir, 'scripts/profile-env.mjs'), name], { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)))

const SET = ['EAS_BUILD_PROFILE', 'LYFTR_VERSION', 'LYFTR_UPDATES']
const before = SET.map((key) => [key, process.env[key]] as const)
afterEach(() => { for (const [key, value] of before) { if (value === undefined) delete process.env[key]; else process.env[key] = value } })
const configOf = (env: Record<string, string>) => {
  for (const key of SET) delete process.env[key]
  Object.assign(process.env, env)
  return appConfig({ config: app.expo })
}

it.each([['production', 'production'], ['testflight', 'test']])('%s loads fixes from the channel %s, by our own check only', (profile, channel) => {
  expect(eas.build[profile].channel).toBe(channel)
  const { updates, runtimeVersion } = configOf({ ...envOf(profile), LYFTR_VERSION: '1.0.0', EAS_BUILD_PROFILE: profile })
  expect(updates).toEqual({ enabled: true, url: expect.stringMatching(/^https:\/\/u\.expo\.dev\/[0-9a-f-]{36}$/), checkAutomatically: 'NEVER', fallbackToCacheTimeout: 0 })
  expect(runtimeVersion).toEqual({ policy: 'fingerprint' })
})

it('the Google Play build loads them like the App Store\'s, and a fix for it takes its profile', () => {
  // Without the profile's values a fix would have no shop, and another runtime version.
  expect(envOf('play')).toEqual({ ...envOf('production'), EXPO_PUBLIC_PLAY_STORE: '1' })
  const workflow = codeOf('../../.github/workflows/send-fix.yml')
  expect(workflow.match(/inputs\.platform == 'android' && 'play' \|\| 'production'/g)).toHaveLength(2)
  expect(workflow).toContain('options: [ios, android]')
})

it('the APK on GitHub, Expo Go, development and the web have it switched off', () => {
  expect(eas.build.preview.channel).toBeUndefined()
  for (const env of [{ ...envOf('preview'), EAS_BUILD_PROFILE: 'preview' }, {}]) {
    const config = configOf(env)
    expect(config.updates).toEqual({ enabled: false })
    expect(config.runtimeVersion).toBeUndefined()
  }
  expect(() => configOf({ EAS_BUILD_PROFILE: 'preview', LYFTR_UPDATES: '1' })).toThrow('LYFTR_UPDATES')
})

it('one file talks to the tool, and nothing restarts the app but a new time zone', () => {
  expect(offenders([/['"]expo-updates['"]/], new Set(), ['src', 'app'])).toEqual(['src/lib/smallFixes.ts'])
  expect([...sourcesIn('src'), ...sourcesIn('app')].filter((p) => /\breloadAsync\b|reloadAppAsync/.test(codeOf(p)))).toEqual(['src/lib/newZone.ts'])
  expect(codeOf('src/lib/newZone.ts')).not.toMatch(/\breloadAsync\b/)
})

it('a fix made with other public values than the build gets another runtime version', () => {
  const build = publicValues({ EXPO_PUBLIC_PHONE: '1', EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local', PATH: '/bin' })
  expect(publicValues({ EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local', EXPO_PUBLIC_PHONE: '1', EXPO_PUBLIC_PROJECT_ROOT: '/home/x' })).toBe(build)
  expect(publicValues({ EXPO_PUBLIC_CLOUD_SERVER_URL: 'https://cloud.lyftr.local' })).not.toBe(build)
})

describe('the guard in CI', () => {
  let root = ''
  const steps = () => join(root, 'packages/shared/src/phone/upgrades.ts')
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@test.local', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const commit = (text: string) => { git('add', '-A'); git('commit', '-qm', text) }
  const guard = (...args: string[]) => { const r = spawnSync('node', [join(root, 'apps/app/scripts/fix-guard.mjs'), ...args], { encoding: 'utf8' }); return { ok: r.status === 0, said: r.stdout + r.stderr } }
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'lyftr-fix-guard-'))
    mkdirSync(join(root, 'apps/app/scripts'), { recursive: true })
    mkdirSync(join(root, 'packages/shared/src/phone'), { recursive: true })
    for (const file of ['fix-guard.mjs', 'fix-parts.js']) cpSync(join(appDir, 'scripts', file), join(root, 'apps/app/scripts', file))
    writeFileSync(steps(), 'one step\n')
    git('init', '-q', '-b', 'main')
    commit('store build')
    git('tag', 'build')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('lets a fix of the looks through', () => {
    writeFileSync(join(root, 'screen.tsx'), 'fixed\n')
    commit('fix')
    expect(guard('build')).toEqual({ ok: true, said: expect.stringContaining('the same as in build') })
  })
  it('refuses without a build, or with one that is not there', () => {
    expect(guard().ok).toBe(false)
    expect(guard('v9.9.9')).toEqual({ ok: false, said: expect.stringContaining('not a commit') })
  })
  it('refuses a fix that is not made on top of the build', () => {
    git('checkout', '-q', '--orphan', 'other')
    commit('another line')
    expect(guard('build')).toEqual({ ok: false, said: expect.stringContaining('does not contain') })
    git('checkout', '-q', 'main')
  })
  it('refuses a fix that changes the database on the phone', () => {
    writeFileSync(steps(), 'one step\nand another\n')
    commit('new column')
    expect(guard('build')).toEqual({ ok: false, said: expect.stringContaining('cannot be taken back') })
  })
})
