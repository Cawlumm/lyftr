import '../src/lib/polyfills'
import '../global.css'
import { useEffect, useRef } from 'react'
import { getLocales } from 'expo-localization'
import { setNumberRegion } from '@lyftr/shared'
import { Platform, useColorScheme, View } from 'react-native'
import { Stack, useSegments } from 'expo-router'
import { isRunningInExpoGo } from 'expo'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { colorScheme } from 'nativewind'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useFonts } from '@expo-google-fonts/outfit/useFonts'
import { Outfit_700Bold } from '@expo-google-fonts/outfit/700Bold'
import { Outfit_800ExtraBold } from '@expo-google-fonts/outfit/800ExtraBold'
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium'
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold'
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold'
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold'
import { useNeedsOnboarding } from '../src/lib/useNeedsOnboarding'
import { useDocumentChrome } from '../src/lib/useDocumentChrome'
import { useOutboxTriggers } from '../src/lib/useOutboxTriggers'
import { usePhoneSync } from '../src/lib/usePhoneSync'
import { useSmallFixes } from '../src/lib/useSmallFixes'
import { useSessionRetry } from '../src/lib/useSessionRetry'
import { useDocumentTitle } from '../src/lib/useDocumentTitle'
import { afterOnboarding } from '../src/lib/afterOnboarding'
import { expectRedirectedStack } from '../src/lib/tabStacks'
import { useFontFallback } from '../src/lib/useFontFallback'
import { useSettingsGateGrace } from '../src/lib/useSettingsGateGrace'
import { startWorkoutActivity } from '../src/lib/workoutActivity'
import { startRestAlarm } from '../src/lib/restAlarm'
import { useDayWatch } from '../src/lib/newDay'
import { useReminders } from '../src/shop/goals'
import { useShopStart } from '../src/shop'
import { useRestAlert } from '../src/lib/restAlert'
import { startActivitySample } from '../src/lib/workoutActivitySample'
import { phoneOffered, useAuthStore, useLanguageStore, useServerInfo, useServerStore, useSettingsStore, useThemeStore, useLogOutbox, useWorkoutOutbox, useWorkoutSession } from '../src/lib/lyftr'
import { useTheme } from '../src/theme/useTheme'
import { LaunchScreen } from '../src/components/auth/LaunchScreen'
import { WarmPictures } from '../src/components/auth/WarmPictures'
import { PageLoad } from '../src/components/shell/PageLoad'
import { FirstPage, useOpeningLimit, waitsForPage } from '../src/lib/opening'
import { KeyboardRoot } from '../src/components/ui/KeyboardAvoid'
import { WorkoutSessionLayer } from '../src/components/workouts/WorkoutSessionLayer'

// Before anything writes a number.
setNumberRegion(getLocales()[0]?.regionCode)

// The native splash stays until the first page is drawn: lib/opening decides when it goes.
SplashScreen.preventAutoHideAsync().catch(() => {})
// Expo Go holds its own loading page the same way, but refuses this.
if (Platform.OS !== 'web' && !isRunningInExpoGo()) SplashScreen.setOptions({ duration: 180, fade: true })

// A build starts from `lyftr:///`, which is Home. Expo Go's address holds no path, and the router then takes
// the first group by name, sign-in, only to be sent on: a blank page and a slide. There it is told.
export const unstable_settings = isRunningInExpoGo() ? { anchor: '(tabs)' } : {}

// Route access is declared, not navigated. Stack.Protected takes a boolean guard and,
// when a screen becomes protected while it is active, expo-router redirects to the first
// available screen and drops the protected entries from history. Nothing here calls
// router.replace, so there is no imperative navigation to argue with the auth store -
// which is precisely what #145 was: the API client pushed /login on a failed refresh
// while the store still said the user was signed in, this layout pushed them back, and
// the two bounced until React threw "Maximum update depth exceeded", leaving an app that
// still drew but answered no presses until it was force-quit.
//
// This is the pattern both frameworks now prescribe. React Navigation's auth-flow guide:
// "you don't manually navigate ... React Navigation will automatically navigate to the
// correct screen when isSignedIn changes". Expo Router shipped Stack.Protected in v5 to
// "avoid imperative redirects"; we are on v6 and were still using the older pattern.
//
// The two guards are complementary on purpose: exactly one group is reachable at any
// moment, so a signed-out user cannot sit on a tab and a signed-in one cannot sit on
// login. Making the loop unrepresentable beats detecting it.
//
// redirectTo is explicit because SDK 58 renders a guarded screen as a redirect to it, and
// the default is the navigator's anchor, which this stack does not have. Signed out it is
// /welcome. Without it a signed-out cold start at "/" (a fresh install, or relaunching after
// sign-out) landed on "Unmatched Route" with no way into the sign-in screens. Signed-in launches were unaffected.
//
// Onboarding is a second pair of complementary guards on the same principle. A new account
// (settings say `onboarded_at: null`) can reach only /onboarding; everyone else can reach
// only the app. Finishing flips the store and the stack redirects, so the flow never
// navigates out of itself. Sibling groups, not nested ones: each carries its own redirectTo.
// Its last screen can start the first workout; the session is then already in the store when the
// guard flips, and the redirect opens it instead of Home. An own plan opens the same way.

// Onboarding and the finish page open with a move of their own out of the screen before them, so
// nothing slides under it.
const SWAP = 'none' as const

function RootStack({ isAuthed, needsOnboarding, workoutRunning }: { isAuthed: boolean; needsOnboarding: boolean; workoutRunning: boolean }) {
  const inApp = isAuthed && !needsOnboarding
  const { colors } = useTheme()
  return (
    // The app's own surface behind every screen: the navigator's is near white, and shows whenever a
    // route's code is still on its way.
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.base } }}
      screenLayout={({ route, children }) => <FirstPage wait={waitsForPage(route.name)}><PageLoad>{children}</PageLoad></FirstPage>}
    >
      <Stack.Protected guard={inApp} redirectTo={isAuthed ? '/onboarding' : '/welcome'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="year-review" />
        <Stack.Screen name="pro" />
        <Stack.Screen name="try" />
        <Stack.Screen name="goal" />
        <Stack.Screen name="goal-start" />
        <Stack.Screen name="goal-session" />
        <Stack.Screen name="goal-things" />
        <Stack.Screen name="workout-done" options={{ animation: SWAP }} />
      </Stack.Protected>
      <Stack.Protected guard={isAuthed && needsOnboarding} redirectTo={workoutRunning ? '/workouts/active' : afterOnboarding()}>
        <Stack.Screen name="onboarding" options={{ animation: SWAP }} />
      </Stack.Protected>
      {/* Straight to onboarding: by way of "/" it would load and mount the tabs only to leave them. */}
      <Stack.Protected guard={!isAuthed} redirectTo={needsOnboarding ? '/onboarding' : '/'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* Opened over onboarding, so it stands outside both pairs. Last, so it is never where a redirect lands. */}
      <Stack.Protected guard={phoneOffered && isAuthed} redirectTo="/">
        <Stack.Screen name="how-it-works" />
      </Stack.Protected>
    </Stack>
  )
}

// Root layout: hydrate persisted state once; the stack below decides what is reachable.
export default function RootLayout() {
  const hydrateAuth = useAuthStore((s) => s.hydrate)
  const hydrateServer = useServerStore((s) => s.hydrate)
  const hydrateTheme = useThemeStore((s) => s.hydrate)
  const hydrateLanguage = useLanguageStore((s) => s.hydrate)
  const hydrateWorkout = useWorkoutSession((s) => s.hydrate)
  const hydrateOutbox = useWorkoutOutbox((s) => s.hydrate)
  const hydrateLogOutbox = useLogOutbox((s) => s.hydrate)
  const hydratePrefs = useSettingsStore((s) => s.hydratePrefs)
  const isHydrated = useAuthStore((s) => s.isHydrated)
  // The settings kept on the phone belong to an account on a server, so both have to be known.
  const serverHydrated = useServerStore((s) => s.isHydrated)
  const themeHydrated = useThemeStore((s) => s.isHydrated)
  const languageHydrated = useLanguageStore((s) => s.isHydrated)
  const isAuthed = useAuthStore((s) => s.isAuthenticated)
  const fetchSettings = useSettingsStore((s) => s.fetch)
  const settingsLoaded = useSettingsStore((s) => s.loaded)
  const needsOnboarding = useNeedsOnboarding()
  const workoutRunning = useWorkoutSession((s) => s.session !== null)
  // While onboarding is up, a session in the store is the first workout its last step just started.
  useEffect(() => {
    if (needsOnboarding) expectRedirectedStack(workoutRunning)
  }, [needsOnboarding, workoutRunning])
  const { mode, isDark, colors } = useTheme()
  const themeChoice = useThemeStore((s) => s.choice)
  const setDeviceScheme = useThemeStore((s) => s.setDevice)
  const deviceScheme = useColorScheme()
  useDocumentTitle(useSegments())
  // Warm the server-info cache while the session is restored, so screens that decide on a
  // server flag in their first render (the year-review banner) usually have it by then.
  useServerInfo()
  useDocumentChrome(mode)
  useOutboxTriggers()
  useDayWatch()
  usePhoneSync()
  useShopStart()
  useSessionRetry()
  const [fontsLoaded, fontError] = useFonts({
    Outfit_700Bold,
    Outfit_800ExtraBold,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  })
  const fontsReady = useFontFallback(fontsLoaded || !!fontError)
  const ready = isHydrated && serverHydrated && themeHydrated && languageHydrated && fontsReady
  useSmallFixes(ready)
  const waitingOnSettings = ready && isAuthed && !settingsLoaded
  const gateGraceOver = useSettingsGateGrace(waitingOnSettings)
  // Someone who just signed up goes to onboarding next. Letting them into the app meanwhile would only
  // pull them out of it again, so the form waits for the read itself, however slow.
  const justRegistered = useAuthStore((s) => s.justRegistered)
  // A stored copy that says onboarding is still to come waits the same grace for the read (another
  // device may have finished it), and is then stood on before anything is drawn.
  const heldBack = useSettingsStore((s) => s.heldBack)
  const standOnCopy = useSettingsStore((s) => s.standOnCopy)
  useEffect(() => {
    if (gateGraceOver && heldBack) standOnCopy()
  }, [gateGraceOver, heldBack, standOnCopy])
  const undecided = waitingOnSettings && (justRegistered || !gateGraceOver || heldBack)
  // Signing in leaves the form up, busy, until the settings say where to go: a loader in between
  // would be a flash. A launch that is already signed in has no form to stay on and gets the loader.
  const signedOutHere = useRef(false)
  if (ready && !waitingOnSettings) signedOutHere.current = !isAuthed

  useEffect(() => {
    hydrateAuth()
    hydrateServer()
    hydrateTheme()
    hydrateLanguage()
    hydrateWorkout()
    hydrateOutbox()
    hydrateLogOutbox()
    // Device-only prefs (workout_layout, rest_enabled, rest_seconds_default). Without
    // this they stay at the store defaults until the settings fetch returns, so a
    // gym-mode user can land on the workout screen in the list layout — the same gap
    // web closes in its own hydrate step.
    hydratePrefs()
    // What the phone does at the end of a rest, and whether that was offered: device-level.
    void useRestAlert.getState().hydrate()
    const stopActivity = startWorkoutActivity()
    const stopSample = startActivitySample()
    // Android's alert at the end of a rest; the iPhone's is native.
    const stopRestAlarm = startRestAlarm()
    return () => {
      stopActivity?.()
      stopSample?.()
      stopRestAlarm?.()
    }
  }, [hydrateAuth, hydrateServer, hydrateTheme, hydrateLanguage, hydrateWorkout, hydrateOutbox, hydrateLogOutbox, hydratePrefs])

  // Whether to show the app or onboarding is decided by the account's settings, so they are
  // read here once signed in. `settingsLoaded` drops back to false on sign-out or a user
  // switch (reset), which re-runs this for the next account. A failed read still sets it,
  // so this cannot loop; it reads as "not gated" (see needsOnboarding). Settings kept on the
  // phone set it at once, and the server is asked behind them.
  useEffect(() => {
    if (ready && isAuthed && !settingsLoaded) void fetchSettings()
  }, [ready, isAuthed, settingsLoaded, fetchSettings])

  useOpeningLimit()

  // Drive NativeWind's className theming from the same store the inline-styled
  // screens read, so `dark:`/CSS-var tokens flip together with useTheme().
  // As the phone: NativeWind must be told so, or it keeps overriding the device's own setting and
  // the app would only ever read its own choice back. The web has a class, which takes the mode.
  useEffect(() => {
    colorScheme.set(themeChoice === 'system' && Platform.OS !== 'web' ? 'system' : mode)
  }, [mode, themeChoice])
  useEffect(() => {
    if (themeChoice === 'system' && (deviceScheme === 'light' || deviceScheme === 'dark')) setDeviceScheme(deviceScheme)
  }, [themeChoice, deviceScheme, setDeviceScheme])

  // The goal reminder (the founder's test build): planned, and taken off on sign-out.
  useReminders(isHydrated && serverHydrated ? isAuthed : undefined, ready && isAuthed && settingsLoaded && !needsOnboarding && !undecided)

  return (
    <SafeAreaProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <KeyboardRoot>
        <WarmPictures />
        {/* While signed in but settings unread, show the loader rather than a stack: the
            gate cannot tell tabs from onboarding yet, and guessing flashes the wrong one
            (and a refresh on /onboarding would bounce to the tabs). Only for a short grace:
            on a dead or slow network the app renders anyway (needsOnboarding reads false until
            loaded), and a first read that later succeeds with onboarded_at null redirects then. */}
        {ready && (!undecided || signedOutHere.current) ? (
          // Android shows what is behind the stack for a moment when one group of screens gives way to
          // another; without this that is the window itself, which is black.
          <View style={{ flex: 1, backgroundColor: colors.base }}>
            <RootStack isAuthed={isAuthed && !undecided} needsOnboarding={needsOnboarding} workoutRunning={workoutRunning} />
          </View>
        ) : (
          <LaunchScreen />
        )}
        {/* Always-mounted session UI (gym overlay + minimized pill), above the tabs so it
            covers the tab bar — mirrors web's Layout. Self-hides when authed/no session. */}
        {ready && isAuthed && settingsLoaded && !needsOnboarding ? <WorkoutSessionLayer /> : null}
      </KeyboardRoot>
    </SafeAreaProvider>
  )
}
