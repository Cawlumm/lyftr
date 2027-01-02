// Which RevenueCat key this run may use. Public SDK keys, from the build's environment only.
import { Platform } from 'react-native'
import Constants, { ExecutionEnvironment } from 'expo-constants'

/** Null: no real store here. */
export function storeKey(): string | null {
  if (Platform.OS === 'web') return null
  // Read behind __DEV__, which Metro folds to false for a release: its bundle does not hold the
  // Test Store key at all, and the SDK would end the app if it were given one.
  const test = __DEV__ ? process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY : undefined
  if (test) return test
  // Expo Go has no store of its own to talk to and takes a Test Store key only.
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null
  // The Android app from GitHub sells nothing, whatever key its build was given (store.android.ts).
  const android = process.env.EXPO_PUBLIC_PLAY_STORE === '1' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY : undefined
  const key = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY : android
  // A Test Store key under another name is refused too.
  return key && !key.startsWith('test_') ? key : null
}
