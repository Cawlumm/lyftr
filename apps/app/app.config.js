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
/* global __dirname */
const fs = require('fs')
const path = require('path')

// Which CPU architectures to compile, per build profile. This has to be dynamic because
// the right answer differs by profile, and getting it wrong costs either download size or
// devices:
//
//   play        omit entirely. It builds an AAB, and Play generates per-device APKs from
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

// What Pro is sold as, and the one door each part is behind (src/shop). Open means required in every
// build: anything else, a __DEV__ or a test switch, counts as shut. The goal plans (src/shop/goals.ts) are
// not in the first store version and not sold: shut, that door leaves no word of them in the app
// (src/shop/goalsHidden.test.tsx), so it may be shut here. Add it to the list when it opens.
const PRO_DOORS = { fit: 'src/shop/fit.ts' }
const shutDoors = () => Object.entries(PRO_DOORS)
  .filter(([name, file]) => !new RegExp(`^export const ${name}\\b[^=\\n]*=\\s*require\\(`, 'm').test(fs.readFileSync(path.join(__dirname, file), 'utf8')))
  .map(([, file]) => file)

// Test doors and stand-ins: they open what is not for sale yet, sign in to the demo or show a made-up
// phone. Our own test builds may have them, a production build never.
const TEST_SWITCHES = [
  'EXPO_PUBLIC_TRY_GOALS',
  'EXPO_PUBLIC_ASSISTANT_TEST',
  'EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE',
  'EXPO_PUBLIC_LIVE_ACTIVITY_SAMPLE_SERVER',
  'EXPO_PUBLIC_REST_ALERT_PREVIEW',
  'EXPO_PUBLIC_REMINDER_PREVIEW',
]

// The two kinds of Android build: with EXPO_PUBLIC_PLAY_STORE=1, from the "play" profile alone, the app for
// Google Play, which sells Pro through Google. Without it the APK on GitHub, which holds no billing library
// (react-native.config.js, src/shop/store.android.ts).
const STORE_PROFILES = ['production', 'play']

// Small fixes over the air (docs/guides/updates.md): LYFTR_UPDATES=1 comes from the store profiles in
// eas.json. Everything else (the GitHub APK, Expo Go, development, the web) has the tool switched off
// and never asks Expo's servers. Not read from EAS_BUILD_PROFILE: `eas update` has no profile, and its
// config has to come out the same as the build's or the fix fits no phone.
const updatesConfig = (projectId) => (on('LYFTR_UPDATES')
  ? {
      runtimeVersion: { policy: 'fingerprint' },
      updates: {
        enabled: true,
        url: `https://u.expo.dev/${projectId}`,
        // The app asks by itself, so that its switch can end it (src/lib/smallFixes.ts).
        checkAutomatically: 'NEVER',
        // The start never waits for a download.
        fallbackToCacheTimeout: 0,
      },
    }
  : { updates: { enabled: false } })

module.exports = ({ config }) => {
  const profile = process.env.EAS_BUILD_PROFILE
  const store = STORE_PROFILES.includes(profile)
  const play = on('EXPO_PUBLIC_PLAY_STORE')
  const archs = BUILD_ARCHS[profile]
  const version = process.env.LYFTR_VERSION || config.version
  // The App Store takes three plain numbers and nothing else, and Google is given the same. A store build
  // must not go out as the placeholder.
  if ((store || profile === 'testflight') && !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`A ${process.env.EAS_BUILD_PROFILE} build needs LYFTR_VERSION as three plain numbers, for example 1.0.0 (got ${version}).`)
  }
  // The app on the phone is the hosted one: without the service's address nobody can make an account
  // and nothing is backed up. A build with no accounts on purpose says so.
  if (process.env.EAS_BUILD_PROFILE === 'production' && on('EXPO_PUBLIC_PHONE') && !on('LYFTR_PHONE_WITHOUT_ACCOUNTS')
    && !/^https:\/\/[^/\s]+/.test(process.env.EXPO_PUBLIC_CLOUD_SERVER_URL ?? '')) {
    throw new Error(`A production build with EXPO_PUBLIC_PHONE=1 needs EXPO_PUBLIC_CLOUD_SERVER_URL as an https address (got ${process.env.EXPO_PUBLIC_CLOUD_SERVER_URL || 'nothing'}). For a phone-only build without accounts, set LYFTR_PHONE_WITHOUT_ACCOUNTS=1.`)
  }
  // For the App Store every value is there, or the build says which one it goes without on purpose. The
  // values live at Expo, never here (docs/guides/updates.md lists them).
  if (process.env.EAS_BUILD_PROFILE === 'production' && process.env.EAS_BUILD_PLATFORM === 'ios') {
    const accounts = !on('LYFTR_PHONE_WITHOUT_ACCOUNTS')
    const missing = [
      !on('EXPO_PUBLIC_PHONE') && 'EXPO_PUBLIC_PHONE=1',
      accounts && !process.env.EXPO_PUBLIC_CLOUD_SERVER_URL && 'EXPO_PUBLIC_CLOUD_SERVER_URL',
      accounts && !process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID && 'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
      accounts && !on('EXPO_PUBLIC_APPLE_SIGN_IN') && 'EXPO_PUBLIC_APPLE_SIGN_IN=1',
      accounts && !on('LYFTR_WITHOUT_PRO') && !process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY && 'EXPO_PUBLIC_REVENUECAT_IOS_KEY (or LYFTR_WITHOUT_PRO=1 to sell nothing)',
    ].filter(Boolean)
    if (missing.length) {
      throw new Error(`An App Store build is missing: ${missing.join(', ')}. Set them in the EAS environment "production" on expo.dev.`)
    }
  }
  // The same for Google Play. Without these it would go out as the app for a server of one's own, selling
  // nothing, and nothing on screen would say that it was a mistake.
  if (profile === 'play') {
    const missing = [
      !play && 'EXPO_PUBLIC_PLAY_STORE=1',
      !on('EXPO_PUBLIC_PHONE') && 'EXPO_PUBLIC_PHONE=1',
      !/^https:\/\/[^/\s]+/.test(process.env.EXPO_PUBLIC_CLOUD_SERVER_URL ?? '') && 'EXPO_PUBLIC_CLOUD_SERVER_URL as an https address',
      !process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY && 'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY',
    ].filter(Boolean)
    if (missing.length) {
      throw new Error(`A Google Play build is missing: ${missing.join(', ')}. Set them in the EAS environment "production" on expo.dev.`)
    }
    if (process.env.EAS_BUILD_PLATFORM === 'ios') throw new Error('The play profile is for Android. For the App Store use production.')
  }
  if (profile && profile !== 'play' && play) {
    throw new Error(`Only the play profile may have EXPO_PUBLIC_PLAY_STORE set (this is ${profile}): every other Android build is without Google's billing library.`)
  }
  if (profile === 'production' && process.env.EAS_BUILD_PLATFORM === 'android') {
    throw new Error('The production profile is for the App Store. For Google Play use play.')
  }
  // The APK on GitHub is updated by GitHub alone.
  if (process.env.EAS_BUILD_PROFILE === 'preview' && on('LYFTR_UPDATES')) {
    throw new Error('The preview build must not have LYFTR_UPDATES set: only store builds load fixes from Expo.')
  }
  // What the app's own buttons go by (src/lib/socialSignIn.ios.ts). The entitlement and the button come
  // from one setting, so neither is ever there without the other.
  const google = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
  if (google && !google.endsWith('.apps.googleusercontent.com')) {
    throw new Error(`EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID must end in .apps.googleusercontent.com (got ${google}).`)
  }
  const testing = TEST_SWITCHES.filter((name) => process.env[name])
  if (store && testing.length) {
    throw new Error(`A ${profile} build must not have a test switch set: ${testing.join(', ')}.`)
  }
  // A store build holds its own app's public key, or on the iPhone none. The Test Store's key makes the SDK end a
  // release build at launch, and a secret key belongs on the server. Neither value is ever printed.
  if (store) {
    if (process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY) {
      throw new Error('A store build must not have EXPO_PUBLIC_REVENUECAT_TEST_KEY set.')
    }
    if (/^(test|sk)_/.test(process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '')) {
      throw new Error('EXPO_PUBLIC_REVENUECAT_IOS_KEY holds a Test Store or a secret key. A production build takes the Apple app\'s public SDK key.')
    }
    if (/^(test|sk|appl)_/.test(process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '')) {
      throw new Error('EXPO_PUBLIC_REVENUECAT_ANDROID_KEY holds a Test Store, a secret or the Apple app\'s key. A Google Play build takes the Play Store app\'s public SDK key.')
    }
  }
  // With its key the Pro page sells. No build sells a Pro that is not in it.
  const key = ['EXPO_PUBLIC_REVENUECAT_IOS_KEY', play && 'EXPO_PUBLIC_REVENUECAT_ANDROID_KEY'].find((name) => name && process.env[name])
  if (profile && key) {
    const shut = shutDoors()
    if (shut.length) {
      throw new Error(`A build with ${key} would sell Pro without its contents: ${shut.join(', ')} still keep them out. Open those doors to every build, or leave the key out.`)
    }
  }
  // The test switch opens the goal plans and all of Pro with nothing to buy: never beside a real shop.
  if (profile && key && process.env.EXPO_PUBLIC_TRY_GOALS) {
    throw new Error(`A build with ${key} sells Pro, and EXPO_PUBLIC_TRY_GOALS gives it away with goal plans that are not for sale. Leave one of them out.`)
  }
  const apple = process.env.EXPO_PUBLIC_APPLE_SIGN_IN === '1'
  // A run against a test server on this computer (scripts/run-shop-test.sh) is another app to Expo Go,
  // so that it does not share what is stored with the usual one. A build never is: EAS names a profile.
  const devSlug = !process.env.EAS_BUILD_PROFILE && process.env.LYFTR_DEV_SLUG
  return {
    ...config,
    // Without the project id and the owner: with them Expo Go goes by the project, not by the slug.
    ...(devSlug && { slug: devSlug, owner: undefined, extra: { ...config.extra, eas: undefined } }),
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
    ...(play && {
      android: {
        ...config.android,
        // For the alert at the end of a rest. The person switches it on; USE_EXACT_ALARM needs no asking, but
        // Google keeps that one for alarm, timer and calendar apps (docs/guides/live-activity.md).
        permissions: [...(config.android?.permissions ?? []), 'android.permission.SCHEDULE_EXACT_ALARM'],
      },
    }),
    version,
    ...updatesConfig(config.extra?.eas?.projectId),
    plugins: [
      ...(config.plugins ?? []),
      ...(apple ? [] : ['./plugins/withoutAppleSignIn']),
      ...(play ? ['./plugins/withPlayPurchases'] : []),
      ...(archs ? [['expo-build-properties', { android: { buildArchs: archs } }]] : []),
    ],
  }
}
