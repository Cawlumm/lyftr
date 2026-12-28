import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { StorageAdapter, STORAGE_KEYS } from '@lyftr/shared'

// The mobile StorageAdapter: on native, secrets (tokens + cached user) live in the
// Keychain via SecureStore, non-secret prefs in AsyncStorage. On the web target
// (used to drive/verify the app in a browser) SecureStore has no implementation, so
// everything falls back to AsyncStorage (localStorage-backed).
const SECRET = [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.user]
// `phone_`: the account the phone's data is kept in step with (packages/shared/src/phone/account.ts).
const SECURE = new Set<string>([...SECRET, ...SECRET.map((key) => `phone_${key}`)])
const isSecure = (key: string) => Platform.OS !== 'web' && SECURE.has(key)

// iOS starts the app for a press on the lock screen, so a secret has to be readable while the phone is
// locked (Android ignores this). This device only: a refresh token that travelled in a backup would
// be one rotating token on two phones. A restored phone asks its person to sign in again.
const write = (key: string, value: string) =>
  SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY })

// One thing at a time for each secret, so the move below never puts an older value back.
const lines = new Map<string, Promise<unknown>>()
const inLine = <T>(key: string, job: () => Promise<T>): Promise<T> => {
  const next = (lines.get(key) ?? Promise.resolve()).then(job, job)
  lines.set(key, next.catch(() => {}))
  return next
}

// Secrets stored by an earlier version can only be read unlocked. Writing one again with the value it
// has updates it in place. All of them at the first read that works, once in each run of the app.
let moved: Promise<unknown> | null = null
const move = () => (moved ??= Promise.all([...SECURE].map((key) => inLine(key, async () => {
  const value = await SecureStore.getItemAsync(key)
  if (value !== null) await write(key, value)
}))).catch(() => { moved = null }))

export const storage: StorageAdapter = {
  get: async (key) => {
    if (!isSecure(key)) return AsyncStorage.getItem(key)
    const value = await inLine(key, () => SecureStore.getItemAsync(key))
    await move()
    return value
  },
  set: async (key, value) => {
    if (isSecure(key)) await inLine(key, () => write(key, value))
    else await AsyncStorage.setItem(key, value)
  },
  remove: async (key) => {
    if (isSecure(key)) await inLine(key, () => SecureStore.deleteItemAsync(key))
    else await AsyncStorage.removeItem(key)
  },
}
