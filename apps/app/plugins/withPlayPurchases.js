// Only in the build for Google Play. Expo's template opens the app as `singleTask`, and with that a
// purchase is cancelled when the person leaves the app during it, for example to approve it in the app of
// their bank: https://www.revenuecat.com/docs/getting-started/installation/reactnative
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins')

module.exports = (config) =>
  withAndroidManifest(config, (mod) => {
    AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults).$['android:launchMode'] = 'singleTop'
    return mod
  })
