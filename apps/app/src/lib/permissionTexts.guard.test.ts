import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

// Libraries put a permission and a stock text for it into the build unless they are told not to, and
// Apple asks about each one. What a build is made from has only what the app uses.
const APP = join(__dirname, '../..')
const config = JSON.parse(execFileSync(process.execPath, [require.resolve('expo/bin/cli'), 'config', '--type', 'introspect', '--json'], { cwd: APP, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'development' } }))

const USED = ['NSCameraUsageDescription', 'NSLocalNetworkUsageDescription', 'NSPhotoLibraryAddUsageDescription']

it('the iPhone build asks for nothing but what the app uses', () => {
  const texts = Object.keys(config._internal.modResults.ios.infoPlist).filter((key) => key.endsWith('UsageDescription'))
  expect(texts.sort()).toEqual(USED)
  expect(Object.keys(require('../../locales/es.json').ios).sort()).toEqual(USED)
})

it('the Android build has no microphone and no biometrics', () => {
  const asked = (config._internal.modResults.android.manifest.manifest['uses-permission'] as { $: Record<string, string> }[])
    .filter(({ $ }) => $['tools:node'] !== 'remove').map(({ $ }) => $['android:name'])
  expect(asked).toContain('android.permission.CAMERA')
  expect(asked.filter((name) => /AUDIO|BIOMETRIC|FINGERPRINT/.test(name))).toEqual([])
})
