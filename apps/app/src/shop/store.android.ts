// Two kinds of Android build. Google Play's sells through Google; the APK on GitHub sells nothing and holds
// neither this library nor Google's billing library. One setting decides, when the build is made:
// EXPO_PUBLIC_PLAY_STORE=1 (the "play" profile in eas.json). react-native.config.js links the native half by
// the same one, and Metro drops this require without it.
import { revenueCat as none } from './noStore'

export const revenueCat: typeof import('./revenuecat').revenueCat | typeof none = process.env.EXPO_PUBLIC_PLAY_STORE === '1'
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ? (require('./revenuecat') as typeof import('./revenuecat')).revenueCat
  : none
