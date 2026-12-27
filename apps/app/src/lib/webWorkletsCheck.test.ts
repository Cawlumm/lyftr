// metro.config.js answers reanimated's version check with "ok" on web. This runs the real one.
it('the installed worklets is one this reanimated accepts', () => {
  const validate = require('react-native-reanimated/scripts/validate-worklets-version')
  const { version } = require('react-native-reanimated/package.json')
  expect(validate(version)).toEqual({ ok: true })
})
