// What the native builds link, where it differs from "everything installed".
//
// react-native-purchases is not linked into Android: the APK self-hosters install from GitHub carries no
// Google billing library, and there is nothing to sell there yet. To sell on Google Play:
//   1. delete the entry below and src/shop/revenuecat.android.ts,
//   2. give src/shop/keys.ts an Android public SDK key to return (and app.config.js the same guard),
//   3. keep the GitHub APK without it, for example by making this entry depend on the build profile.
module.exports = {
  dependencies: {
    'react-native-purchases': { platforms: { android: null } },
  },
}
