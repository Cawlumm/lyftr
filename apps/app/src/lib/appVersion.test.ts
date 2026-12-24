import Constants from 'expo-constants'
import { appVersion } from './appVersion'

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.0.0-dev' } } }))
const config = Constants.expoConfig as { version: string }

it('reads the version the build was given', () => {
  config.version = '1.2.3'
  expect(appVersion('v9.9.9')).toBe('1.2.3')
})

it('never shows the placeholder', () => {
  config.version = '0.0.0-dev'
  expect(appVersion('v9.9.9')).toBeNull()
})

describe('app.config.js', () => {
  const build = (profile: string | undefined, version: string | undefined) => {
    const env = process.env
    process.env = { ...env, EAS_BUILD_PROFILE: profile, LYFTR_VERSION: version }
    try {
      return require('../../app.config.js')({ config: { version: '0.0.0-dev', plugins: [] } }).version
    } finally {
      process.env = env
    }
  }

  it('gives a store build three plain numbers or fails it', () => {
    expect(build('production', '1.2.3')).toBe('1.2.3')
    for (const bad of [undefined, '1.2', 'v1.2.3', '0.1.0-beta.15']) expect(() => build('production', bad)).toThrow('three plain numbers')
  })

  it('leaves other builds their tag', () => {
    expect(build('preview', '0.1.0-beta.15')).toBe('0.1.0-beta.15')
    expect(build(undefined, undefined)).toBe('0.0.0-dev')
  })
})
