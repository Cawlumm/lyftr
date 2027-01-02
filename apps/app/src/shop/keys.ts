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
  // Expo Go has no Apple store to talk to and takes a Test Store key only.
  if (Platform.OS !== 'ios' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null
  const ios = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
  // A Test Store key under the other name is refused too.
  return ios && !ios.startsWith('test_') ? ios : null
}
