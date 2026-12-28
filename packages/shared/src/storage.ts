// Injected storage abstraction — the one seam that lets the API client and stores
// be platform-agnostic. Web implements this over localStorage; mobile implements it
// over expo-secure-store (tokens) + AsyncStorage (prefs). All async so a secure,
// Keychain-backed implementation is possible.
export interface StorageAdapter {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  remove(key: string): Promise<void>
}

// A read at start gets one more try: a key store can refuse once and answer the next time.
export const readTwice = <T>(read: () => Promise<T>): Promise<T> => read().catch(read)

// Canonical storage keys — kept identical to the web app's localStorage keys so a
// future web migration to @lyftr/shared is a drop-in.
export const STORAGE_KEYS = {
  access: 'access_token',
  refresh: 'refresh_token',
  user: 'user',
  serverUrl: 'server_url',
  // Set while the app is on the public demo; the address itself is never stored.
  demo: 'demo',
} as const

// One flag per recap year, so dismissing 2026's banner doesn't hide 2027's.
export const yearReviewDismissedKey = (year: number): string => `lyftr.yearReview.dismissed.${year}`
