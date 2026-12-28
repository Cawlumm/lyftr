// A store build of the app on the phone without the hosted service's address has no accounts and
// no backup, and nothing on screen would say that it was a mistake (app.config.js).
const appConfig = require('../../app.config.js') as (arg: { config: object }) => object

const SET = ['EAS_BUILD_PROFILE', 'LYFTR_VERSION', 'EXPO_PUBLIC_PHONE', 'EXPO_PUBLIC_CLOUD_SERVER_URL', 'LYFTR_PHONE_WITHOUT_ACCOUNTS']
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
