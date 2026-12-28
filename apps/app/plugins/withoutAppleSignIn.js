// Expo gives an app that has expo-apple-authentication installed Apple's entitlement, whatever its
// config says, and a build with an entitlement its profile has not got cannot be signed. app.config.js
// adds this to a build without the button. A mod added before Expo's own runs after it.
const { withEntitlementsPlist } = require('expo/config-plugins')

module.exports = (config) =>
  withEntitlementsPlist(config, (mod) => {
    delete mod.modResults['com.apple.developer.applesignin']
    return mod
  })
