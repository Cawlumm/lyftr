// App-wide singletons: one API client + the Zustand stores, all bound to the mobile
// SecureStore/AsyncStorage adapter. Import these hooks anywhere in the app.
import * as Localization from 'expo-localization'
import { Platform } from 'react-native'
import {
  createClient,
  createUseRestTimer,
  createUseDisplayName,
  createAuthStore,
  createServerStore,
  createSettingsStore,
  createThemeStore,
  createLanguageStore,
  createWorkoutSession,
  i18n,
  testServerConnection,
  useServerInfoFor,
} from '@lyftr/shared'
import { storage } from './storage'

export const client = createClient(storage, {
  // A failed refresh means the session is dead. Say that ONCE, in the one place that
  // owns it - the store - and let app/_layout.tsx's gate move the user. This used to
  // also call router.replace('/login') while leaving isAuthenticated true, so the gate
  // saw an authed user in the (auth) group and sent them back; the screens refetched, the
  // refresh failed again, and the two bounced until React threw "Maximum update depth
  // exceeded" and the app stopped answering presses until it was force-quit (#145).
  //
  // Fire-and-forget because this runs inside an axios interceptor, which cannot await.
  // logout() clears the same storage keys the interceptor already cleared, which is
  // harmless, and flips isAuthenticated - the part that was missing.
  onAuthFailure: () => {
    void useAuthStore.getState().logout()
  },
  getLocale: () => i18n.resolvedLanguage,
})

export const useAuthStore = createAuthStore(client, storage)
export const useServerStore = createServerStore(storage)
// Ask the OS, not Intl: Hermes doesn't expose the device zone to JavaScript, so a
// polyfilled Intl.DateTimeFormat().resolvedOptions().timeZone reports "UTC" on
// every phone — which would look like the feature worked while doing nothing.
const detectTimezone = () => Localization.getCalendars()[0]?.timeZone ?? null

export const useSettingsStore = createSettingsStore(client, storage, detectTimezone)
// Settings belong to an account. Without this, signing out and in as someone else kept the
// first account's unit and display name until the app restarted, because fetch() is a no-op
// once loaded — and the year recap drew that other person's name on an image made to share.
useAuthStore.subscribe((now, before) => {
  const left = before.isAuthenticated && !now.isAuthenticated
  const switched = !!before.user && !!now.user && before.user.id !== now.user.id
  if (left || switched) useSettingsStore.getState().reset()
})
// Light-first on mobile, dark-first on web (per product; the old web app defaulted to dark, and
// index.html paints that dark surface before JS runs). The stored 'theme' key wins on both.
export const useThemeStore = createThemeStore(storage, Platform.OS === 'web' ? 'dark' : 'light')
// Raw device tags only; shared resolveLanguage() decides which supported language they mean.
const detectLanguages = () => Localization.getLocales().map((l) => l.languageTag)
export const useLanguageStore = createLanguageStore(storage, detectLanguages)
// Workout session state (active workout + gym UI position) — device-local via
// AsyncStorage; rest-timer state is in-memory only (see the store).
export const useWorkoutSession = createWorkoutSession(storage)


// Rest-timer state derived from the session store above. Logic in @lyftr/shared.
export const useRestTimer = createUseRestTimer(useWorkoutSession)

export const useDisplayName = createUseDisplayName(useSettingsStore, useAuthStore)

// The selected server's /info — version and whether it is taking new accounts. Same
// hook and same cache the web uses; only the store binding differs.
export const useServerInfo = () =>
  useServerInfoFor(useServerStore((s) => s.serverUrl), testServerConnection)
