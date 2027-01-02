// What the native builds link, where it differs from "everything installed".
//
// react-native-purchases brings Google's billing library into an Android build. Only the one for Google Play
// has it (EXPO_PUBLIC_PLAY_STORE=1, the "play" profile in eas.json); the APK people download from GitHub
// does not. src/shop/store.android.ts takes the JavaScript half by the same setting.
const play = process.env.EXPO_PUBLIC_PLAY_STORE === '1'

module.exports = {
  dependencies: play ? {} : { 'react-native-purchases': { platforms: { android: null } } },
}
