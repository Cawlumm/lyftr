// Dynamic Expo config. Everything static still lives in app.json; this file exists for
// one job: the app's version is whatever release is being built, and nothing else.
//
// The tag is the version (#77 unified the namespace across backend/web/mobile), so a
// version committed to app.json could only ever be a second copy of that fact — one
// that drifts the first time someone forgets to bump it, and that CI would have to
// overwrite on every build to be safe. Reading it from the environment removes the
// copy instead of policing it.
//
// LYFTR_VERSION is set by .github/workflows/eas-build.yml from the tag being built.
// Unset (local dev, a dry run, `npx expo start`) falls back to app.json's placeholder,
// which is deliberately not a real release number.
// Which CPU architectures to compile, per build profile. This has to be dynamic because
// the right answer differs by profile, and getting it wrong costs either download size or
// devices:
//
//   production  omit entirely. It builds an AAB, and Play generates per-device APKs from
//               it — "only the code and resources that are needed for a specific device
//               are downloaded". Restricting ABIs here buys nothing and only removes
//               devices you could otherwise serve. Play's 64-bit rule is ADDITIVE: every
//               32-bit ABI you ship needs a 64-bit counterpart, not the reverse, so
//               armeabi-v7a is still allowed and still has users.
//
//   preview     the one that matters. It builds a single universal APK, which is what
//               gets attached to a GitHub Release and side-loaded by testers, so every
//               ABI in it is in everyone's download. armeabi-v7a is kept for old phones;
//               x86_64 is kept because the same artifact has to install on the Android
//               emulator we test on. x86 is dropped — 32-bit emulator-only, and it was
//               47% of the download.
//
//
// Default when unset is all four: armeabi-v7a, arm64-v8a, x86, x86_64.
const BUILD_ARCHS = {
  preview: ['armeabi-v7a', 'arm64-v8a', 'x86_64'],
}

// Switches of the Live Activity, read by the native module from the app's Info.plist. All off
// unless the build's environment sets them to 1 (docs/guides/live-activity.md):
//   LYFTR_ACTIVITY_HAPTIC         a vibration for each press on the card that was taken (an experiment)
//   LYFTR_ACTIVITY_MOVING_FIGURE  the figure on the card moves between two poses (a demo)
//   LYFTR_TIME_SENSITIVE          the entitlement that lets the alert at the end of a rest through a
//                                 Focus. Left out, the alert is an ordinary one and the build needs
//                                 nothing from the provisioning profile.
//   LYFTR_ACTIVITY_REST_LINE=0    takes the line that drains with the rest off the card. It moves
//                                 without a stop, and a test driver that waits for a still screen
//                                 then waits out its limit at every step (the simulator job).
const on = (name) => process.env[name] === '1'

module.exports = ({ config }) => {
  const archs = BUILD_ARCHS[process.env.EAS_BUILD_PROFILE]
  const version = process.env.LYFTR_VERSION || config.version
  // The App Store takes three plain numbers and nothing else, and a store build must not go out
  // as the placeholder.
  if (process.env.EAS_BUILD_PROFILE === 'production' && !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`A production build needs LYFTR_VERSION as three plain numbers, for example 1.0.0 (got ${version}).`)
  }
  // The app on the phone is the hosted one: without the service's address nobody can make an account
  // and nothing is backed up. A build with no accounts on purpose says so.
  if (process.env.EAS_BUILD_PROFILE === 'production' && on('EXPO_PUBLIC_PHONE') && !on('LYFTR_PHONE_WITHOUT_ACCOUNTS')
    && !/^https:\/\/[^/\s]+/.test(process.env.EXPO_PUBLIC_CLOUD_SERVER_URL ?? '')) {
    throw new Error(`A production build with EXPO_PUBLIC_PHONE=1 needs EXPO_PUBLIC_CLOUD_SERVER_URL as an https address (got ${process.env.EXPO_PUBLIC_CLOUD_SERVER_URL || 'nothing'}). For a phone-only build without accounts, set LYFTR_PHONE_WITHOUT_ACCOUNTS=1.`)
  }
  // What the app's own buttons go by (src/lib/socialSignIn.ios.ts). The entitlement and the button come
  // from one setting, so neither is ever there without the other.
  const google = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
  if (google && !google.endsWith('.apps.googleusercontent.com')) {
    throw new Error(`EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID must end in .apps.googleusercontent.com (got ${google}).`)
  }
  const apple = process.env.EXPO_PUBLIC_APPLE_SIGN_IN === '1'
  return {
    ...config,
    ios: {
      ...config.ios,
      ...(apple && { usesAppleSignIn: true }),
      infoPlist: {
        ...config.ios?.infoPlist,
        LyftrActivityPressHaptic: on('LYFTR_ACTIVITY_HAPTIC'),
        LyftrActivityMovingFigure: on('LYFTR_ACTIVITY_MOVING_FIGURE'),
        LyftrActivityRestLine: process.env.LYFTR_ACTIVITY_REST_LINE !== '0',
      },
      entitlements: {
        ...config.ios?.entitlements,
        ...(on('LYFTR_TIME_SENSITIVE') && { 'com.apple.developer.usernotifications.time-sensitive': true }),
      },
    },
    version,
    plugins: [
      ...(config.plugins ?? []),
      'expo-notifications',
      ...(apple ? [] : ['./plugins/withoutAppleSignIn']),
      ...(archs ? [['expo-build-properties', { android: { buildArchs: archs } }]] : []),
    ],
  }
}
