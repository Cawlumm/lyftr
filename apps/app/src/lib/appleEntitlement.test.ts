import { spawnSync } from 'child_process'
import { join } from 'path'

// What a build's entitlements come out as, by Expo's own steps and without writing a file. In a process
// of its own: the config reads the environment.
const read = `
const { getPrebuildConfigAsync } = require('@expo/prebuild-config')
const { compileModsAsync } = require('@expo/config-plugins')
const projectRoot = process.cwd()
getPrebuildConfigAsync(projectRoot, { platforms: ['ios'] })
  .then(({ exp }) => compileModsAsync(exp, { projectRoot, introspect: true, platforms: ['ios'], assertMissingModProviders: false }))
  .then((c) => process.stdout.write('=' + JSON.stringify(c.ios.entitlements)))`

it.each([[undefined, undefined], ['1', ['Default']]])('EXPO_PUBLIC_APPLE_SIGN_IN %s: Apple\'s entitlement %j', (value, entitlement) => {
  const env = { ...process.env, EXPO_PUBLIC_APPLE_SIGN_IN: value }
  if (!value) delete env.EXPO_PUBLIC_APPLE_SIGN_IN
  const { stdout } = spawnSync(process.execPath, ['-e', read], { cwd: join(__dirname, '../..'), env, encoding: 'utf8' })
  expect(JSON.parse(stdout.split('=').at(-1)!)['com.apple.developer.applesignin']).toEqual(entitlement)
}, 60_000)
