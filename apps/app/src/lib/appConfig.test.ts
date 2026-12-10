// app.json holds the static config and app.config.js layers the per-profile parts on top, so
// the shipped manifest is only knowable by evaluating both. These tests pin the two things a
// stray plugin or a dependency bump would change silently: the permission list Play reviews
// (Health Connect permissions need a Play declaration) and the SDK floor Health Connect needs.
import appJson from '../../app.json'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const dynamicConfig = require('../../app.config.js') as (ctx: { config: unknown }) => {
  plugins: unknown[]
}

const PROFILES = [undefined, 'development', 'preview', 'production']

function resolved(profile: string | undefined) {
  const before = process.env.EAS_BUILD_PROFILE
  if (profile === undefined) delete process.env.EAS_BUILD_PROFILE
  else process.env.EAS_BUILD_PROFILE = profile
  try {
    return dynamicConfig({ config: appJson.expo })
  } finally {
    if (before === undefined) delete process.env.EAS_BUILD_PROFILE
    else process.env.EAS_BUILD_PROFILE = before
  }
}

describe('android permissions', () => {
  it('declares exactly CAMERA and the two health permissions', () => {
    expect([...appJson.expo.android.permissions].sort()).toEqual([
      'android.permission.CAMERA',
      'android.permission.health.READ_WEIGHT',
      'android.permission.health.WRITE_EXERCISE',
    ])
  })

  it('keeps the blocked permissions', () => {
    expect(appJson.expo.android.blockedPermissions).toEqual(
      expect.arrayContaining([
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.RECORD_AUDIO',
      ]),
    )
  })

  it('registers the Health Connect config plugin', () => {
    expect(appJson.expo.plugins).toContain('react-native-health-connect')
  })
})

describe('expo-build-properties', () => {
  it.each(PROFILES)('has one entry with minSdk 26 on profile %s', (profile) => {
    const entries = resolved(profile).plugins.filter(
      (p) => Array.isArray(p) && p[0] === 'expo-build-properties',
    ) as [string, { android: { minSdkVersion: number; buildArchs?: string[] } }][]
    expect(entries).toHaveLength(1)
    expect(entries[0][1].android.minSdkVersion).toBe(26)
  })

  it('builds the development client for arm64 and x86_64 only', () => {
    const entry = resolved('development').plugins.find(
      (p) => Array.isArray(p) && p[0] === 'expo-build-properties',
    ) as [string, { android: { buildArchs: string[] } }]
    expect(entry[1].android.buildArchs).toEqual(['arm64-v8a', 'x86_64'])
  })
})
