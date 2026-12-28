import Constants from 'expo-constants'
import { Platform } from 'react-native'

// The version this build was given (app.config.js), or null for a development one: app.json's
// placeholder is no version. A released web app is built without one and is served by its own
// server, so it goes by the server's.
export function appVersion(serverVersion?: string): string | null {
  const built = Constants.expoConfig?.version
  if (built && !built.endsWith('-dev')) return built
  if (Platform.OS !== 'web' || __DEV__) return null
  return serverVersion && /^v?\d+\.\d+\.\d+/.test(serverVersion) ? serverVersion : null
}
