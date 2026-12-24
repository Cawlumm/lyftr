import { Text } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { renderRouter, screen, act, waitFor } from 'expo-router/testing-library'
import type { UserSettings } from '@lyftr/shared'
import RootLayout from '../../app/_layout'
import { SETTINGS_GATE_GRACE_MS } from '../lib/useSettingsGateGrace'
import { client, useAuthStore, useSettingsStore, useWorkoutSession } from '../lib/lyftr'

// Renders the REAL root layout over stub routes and drives the real stores, so what is
// proved is the guard structure in app/_layout.tsx: a new account reaches only
// /onboarding, everyone else only the app, and nothing is chosen until settings are read.

const mockSecure: Record<string, string> = {}
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockSecure[k] ?? null,
  setItemAsync: async (k: string, v: string) => { mockSecure[k] = v },
  deleteItemAsync: async (k: string) => { delete mockSecure[k] },
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('../../global.css', () => ({}), { virtual: true })
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: async () => {},
  hideAsync: async () => {},
}))
jest.mock('@expo-google-fonts/outfit', () => ({
  useFonts: () => [true, null],
  Outfit_700Bold: 1,
  Outfit_800ExtraBold: 1,
}))
jest.mock('@expo-google-fonts/plus-jakarta-sans', () => ({
  PlusJakartaSans_500Medium: 1,
  PlusJakartaSans_600SemiBold: 1,
  PlusJakartaSans_700Bold: 1,
  PlusJakartaSans_800ExtraBold: 1,
}))
jest.mock('../components/auth/LaunchScreen', () => ({
  LaunchScreen: () => mockMarker('LOADING'),
}))
jest.mock('../components/workouts/WorkoutSessionLayer', () => ({
  WorkoutSessionLayer: () => mockMarker('SESSION'),
}))
jest.mock('../lib/useOutboxTriggers', () => ({ useOutboxTriggers: () => {} }))
jest.mock('../lib/useDocumentChrome', () => ({ useDocumentChrome: () => {} }))
jest.mock('../components/onboarding/OnboardingScreen', () => ({
  OnboardingScreen: () => mockMarker('ONBOARDING'),
}))

function mockMarker(label: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('react').createElement(require('react-native').Text, null, label)
}

let tabsDrawn = false
const routes = {
  _layout: RootLayout,
  '(tabs)/_layout': () => {
    tabsDrawn = true
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Slot } = require('expo-router')
    return <Slot />
  },
  '(tabs)/index': () => <Text>HOME</Text>,
  '(tabs)/workouts/active': () => <Text>ACTIVE</Text>,
  'year-review': () => <Text>YEAR</Text>,
  'how-it-works': () => <Text>HOW IT WORKS</Text>,
  onboarding: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { OnboardingScreen } = require('../components/onboarding/OnboardingScreen')
    return <OnboardingScreen />
  },
  '(auth)/_layout': () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Slot } = require('expo-router')
    return <Slot />
  },
  '(auth)/welcome': () => <Text>WELCOME</Text>,
  '(auth)/login': () => <Text>LOGIN</Text>,
}

const base: UserSettings = {
  user_id: 1, weight_unit: 'lbs', calorie_target: 2000, protein_target: 150,
  carb_target: 250, fat_target: 65, timezone: 'UTC',
}

function seed(opts: { authed: boolean; settings?: Partial<UserSettings> | 'fail' | 'pending' }) {
  for (const k of Object.keys(mockSecure)) delete mockSecure[k]
  if (opts.authed) {
    mockSecure.access_token = 'a'
    mockSecure.user = JSON.stringify({ id: 1, email: 'a@b.c' })
  }
  jest.spyOn(client.userAPI, 'me').mockResolvedValue({ id: 1, email: 'a@b.c' } as never)
  jest.spyOn(client.userAPI, 'getSettings').mockImplementation(() => {
    if (opts.settings === 'fail') return Promise.reject(new Error('network'))
    if (opts.settings === 'pending') return new Promise(() => {})
    return Promise.resolve({ ...base, ...opts.settings } as UserSettings)
  })
}

beforeEach(async () => {
  await AsyncStorage.clear()
  useSettingsStore.getState().reset()
  useWorkoutSession.getState().cancelSession()
  useAuthStore.setState({ user: null, isAuthenticated: false, isHydrated: false, justRegistered: false })
})
afterEach(() => jest.restoreAllMocks())

describe('onboarding route gate', () => {
  it('sends a new account (onboarded_at null) to onboarding, not the tabs', async () => {
    seed({ authed: true, settings: { onboarded_at: null } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
    expect(screen.queryByText('HOME')).toBeNull()
    expect(screen.queryByText('SESSION')).toBeNull()
  })

  it('keeps an onboarded account in the tabs and out of /onboarding', async () => {
    seed({ authed: true, settings: { onboarded_at: '2026-01-01T00:00:00Z' } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
    expect(screen.getByText('SESSION')).toBeTruthy()
    await act(async () => { router.navigate('/onboarding') })
    expect(screen.queryByText('ONBOARDING')).toBeNull()
    expect(screen.getByText('HOME')).toBeTruthy()
  })

  // The phone way's page: with the build switch unset there is no way to it.
  it.each([
    ['in the app', '2026-01-01T00:00:00Z', 'HOME'],
    ['during onboarding', null, 'ONBOARDING'],
  ])('keeps /how-it-works out of reach %s with the switch off', async (_name, onboarded_at, there) => {
    seed({ authed: true, settings: { onboarded_at } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText(there)).toBeTruthy())
    await act(async () => { router.push('/how-it-works') })
    expect(screen.queryByText('HOW IT WORKS')).toBeNull()
  })

  it('shows neither while settings are unread', async () => {
    seed({ authed: true, settings: 'pending' })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('LOADING')).toBeTruthy())
    expect(screen.queryByText('HOME')).toBeNull()
    expect(screen.queryByText('ONBOARDING')).toBeNull()
    expect(screen.queryByText('SESSION')).toBeNull()
  })

  describe('slow settings read', () => {
    const slow = { timeout: SETTINGS_GATE_GRACE_MS + 3000 }

    function seedDeferred() {
      seed({ authed: true, settings: 'pending' })
      let resolve!: (s: UserSettings) => void
      jest.spyOn(client.userAPI, 'getSettings').mockImplementation(
        () => new Promise<UserSettings>((r) => { resolve = r })
      )
      return (s: Partial<UserSettings>) => resolve({ ...base, ...s } as UserSettings)
    }

    function seedSignedOut() {
      for (const k of Object.keys(mockSecure)) delete mockSecure[k]
    }

    it('shows the tabs after the grace while the read is still pending', async () => {
      seedDeferred()
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('LOADING')).toBeTruthy())
      await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy(), slow)
      expect(screen.queryByText('LOADING')).toBeNull()
      expect(screen.queryByText('SESSION')).toBeNull()
    }, 10000)

    it('routes to onboarding when a late read succeeds with onboarded_at null', async () => {
      const finish = seedDeferred()
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy(), slow)
      await act(async () => { finish({ onboarded_at: null }) })
      await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
      expect(screen.queryByText('HOME')).toBeNull()
    }, 10000)

    it('a late read of an onboarded account keeps the tabs and brings the session layer', async () => {
      const finish = seedDeferred()
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy(), slow)
      await act(async () => { finish({ onboarded_at: '2026-01-01T00:00:00Z' }) })
      await waitFor(() => expect(screen.getByText('SESSION')).toBeTruthy())
      expect(screen.getByText('HOME')).toBeTruthy()
    }, 10000)

    // Letting a new account in would only pull it out again once the read says it has not onboarded.
    it('someone who just signed up waits for the read, past the grace, and goes to onboarding', async () => {
      const finish = seedDeferred()
      jest.spyOn(client.authAPI, 'register').mockResolvedValue({ token: 'a', refresh_token: 'r', user: { id: 1, email: 'a@b.c' } } as never)
      seedSignedOut()
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('WELCOME')).toBeTruthy())
      await act(async () => { await useAuthStore.getState().register('a@b.c', 'long-enough') })
      await act(async () => { await jest.advanceTimersByTimeAsync(SETTINGS_GATE_GRACE_MS + 400) })
      expect(screen.queryByText('HOME')).toBeNull()
      expect(screen.getByText('WELCOME')).toBeTruthy()
      await act(async () => { finish({ onboarded_at: null }) })
      await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
    }, 10000)

    it('a fast read never shows the tabs before it lands', async () => {
      seed({ authed: true, settings: { onboarded_at: null } })
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
      expect(screen.queryByText('HOME')).toBeNull()
    })
  })

  it('treats an old backend (no onboarded_at key) as done', async () => {
    seed({ authed: true, settings: {} })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
  })

  it('treats a failed settings read as done', async () => {
    seed({ authed: true, settings: 'fail' })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
  })

  it('survives a refresh on /onboarding for a new account', async () => {
    seed({ authed: true, settings: { onboarded_at: null } })
    await renderRouter(routes, { initialUrl: '/onboarding' })
    await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
  })

  it('moves to the tabs when onboarding completes', async () => {
    seed({ authed: true, settings: { onboarded_at: null } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
    await act(async () => {
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, onboarded_at: '2026-01-01T00:00:00Z' } }))
    })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
    expect(screen.queryByText('ONBOARDING')).toBeNull()
  })

  it('opens the running workout when onboarding completes with one started', async () => {
    seed({ authed: true, settings: { onboarded_at: null } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
    await act(async () => { useWorkoutSession.getState().startSession('Full body A', [], 1, 1) })
    expect(screen.getByText('ONBOARDING')).toBeTruthy()
    await act(async () => {
      useSettingsStore.setState((s) => ({ settings: { ...s.settings, onboarded_at: '2026-01-01T00:00:00Z' } }))
    })
    await waitFor(() => expect(screen.getByText('ACTIVE')).toBeTruthy())
    expect(screen.queryByText('ONBOARDING')).toBeNull()
  })

  it('re-engages the loader when settings are reset (user switch)', async () => {
    seed({ authed: true, settings: { onboarded_at: '2026-01-01T00:00:00Z' } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
    jest.spyOn(client.userAPI, 'getSettings').mockImplementation(() => new Promise(() => {}))
    await act(async () => { useSettingsStore.getState().reset() })
    expect(screen.getByText('LOADING')).toBeTruthy()
    expect(screen.queryByText('HOME')).toBeNull()
    expect(screen.queryByText('SESSION')).toBeNull()
  })

  it('dev replay forces onboarding for an onboarded user and finishing returns to tabs', async () => {
    seed({ authed: true, settings: { onboarded_at: '2026-01-01T00:00:00Z' } })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
    await act(async () => { useSettingsStore.getState().setDebugReplayOnboarding(true) })
    await waitFor(() => expect(screen.getByText('ONBOARDING')).toBeTruthy())
    expect(screen.queryByText('HOME')).toBeNull()
    jest.spyOn(client.userAPI, 'updateSettings').mockResolvedValue({
      ...base, onboarded_at: '2026-02-02T00:00:00Z',
    } as UserSettings)
    await act(async () => { await useSettingsStore.getState().update({ onboarding_done: true }) })
    await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy())
    expect(screen.queryByText('ONBOARDING')).toBeNull()
    expect(useSettingsStore.getState().debugReplayOnboarding).toBe(false)
  })

  it.each([
    ['a new account', { onboarded_at: null }, 'ONBOARDING'],
    ['an account that is set up', { onboarded_at: '2026-01-01T00:00:00Z' }, 'HOME'],
  ])('signing in keeps the form up until the settings say where %s goes', async (_who, settings, lands) => {
    seed({ authed: false })
    tabsDrawn = false
    let finish!: (s: UserSettings) => void
    jest.spyOn(client.userAPI, 'getSettings').mockImplementation(() => new Promise<UserSettings>((r) => { finish = r }))
    await renderRouter(routes, { initialUrl: '/login' })
    await waitFor(() => expect(screen.getByText('LOGIN')).toBeTruthy())
    await act(async () => { useAuthStore.setState({ user: { id: 1, email: 'a@b.c' }, isAuthenticated: true } as never) })
    expect(screen.getByText('LOGIN')).toBeTruthy()
    expect(screen.queryByText('LOADING')).toBeNull()
    expect(screen.queryByText('HOME')).toBeNull()
    await act(async () => { finish({ ...base, ...settings } as UserSettings) })
    await waitFor(() => expect(screen.getByText(lands)).toBeTruthy())
    expect(screen.queryByText('LOGIN')).toBeNull()
    // Going by way of the tabs would load and mount them for nothing, behind a blank page.
    expect(tabsDrawn).toBe(lands === 'HOME')
  })

  describe('with settings kept on the phone', () => {
    const owner = { user_id: 1, server_url: '' }
    const keep = (onboarded_at: string | null) =>
      AsyncStorage.setItem('lyftr_settings_copy', JSON.stringify({ '1@': { owner, settings: { ...base, onboarded_at } } }))
    const noSignal = () => seed({ authed: true, settings: 'pending' })
    // Before the grace for a slow read is up.
    const atOnce = async (label: string) => {
      await act(async () => { await jest.advanceTimersByTimeAsync(100) })
      expect(screen.getByText(label)).toBeTruthy()
      expect(screen.queryByText('LOADING')).toBeNull()
    }

    it('onboarded, offline: the app at once, with its session layer', async () => {
      await keep('2026-01-01T00:00:00Z')
      noSignal()
      await renderRouter(routes, { initialUrl: '/' })
      await atOnce('HOME')
      expect(screen.getByText('SESSION')).toBeTruthy()
    })

    it('closed half way through onboarding, opened offline: the loader, then onboarding, never Home', async () => {
      await keep(null)
      noSignal()
      tabsDrawn = false
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('LOADING')).toBeTruthy())
      await act(async () => { await jest.advanceTimersByTimeAsync(SETTINGS_GATE_GRACE_MS + 100) })
      expect(screen.getByText('ONBOARDING')).toBeTruthy()
      expect(tabsDrawn).toBe(false)
      // And finishing it needs no signal either, so nobody is held there.
      await act(async () => {
        useWorkoutSession.getState().startSession('Full body A', [], 1, 1)
        await useSettingsStore.getState().finishOnboarding({ weight_unit: 'kg' })
      })
      await waitFor(() => expect(screen.getByText('ACTIVE')).toBeTruthy())
    })

    it('finished on another device since the copy: the link opened, never onboarding', async () => {
      await keep(null)
      seed({ authed: true, settings: { onboarded_at: '2026-01-01T00:00:00Z' } })
      await renderRouter(routes, { initialUrl: '/year-review' })
      await atOnce('YEAR')
      expect(screen.queryByText('ONBOARDING')).toBeNull()
    })

    it('finished on this phone and not yet saved: the app, whatever the copy and the server say', async () => {
      await keep(null)
      await AsyncStorage.setItem('lyftr_onboarding_pending:1@', JSON.stringify({ owner, answers: { weight_unit: 'kg' } }))
      seed({ authed: true, settings: { onboarded_at: null } })
      tabsDrawn = false
      await renderRouter(routes, { initialUrl: '/' })
      await atOnce('HOME')
      await act(async () => { await jest.advanceTimersByTimeAsync(SETTINGS_GATE_GRACE_MS) })
      expect(screen.getByText('HOME')).toBeTruthy()
      expect(screen.queryByText('ONBOARDING')).toBeNull()
      expect(useSettingsStore.getState().settings.weight_unit).toBe('kg')
    })

    it('an old install has nothing kept: offline it opens after the grace, as before', async () => {
      noSignal()
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('LOADING')).toBeTruthy())
      await waitFor(() => expect(screen.getByText('HOME')).toBeTruthy(), { timeout: SETTINGS_GATE_GRACE_MS + 3000 })
    }, 10000)

    it('another account\'s copy is not stood on', async () => {
      await AsyncStorage.setItem('lyftr_settings_copy', JSON.stringify({ '2@': { owner: { user_id: 2, server_url: '' }, settings: { ...base, onboarded_at: null } } }))
      noSignal()
      await renderRouter(routes, { initialUrl: '/' })
      await waitFor(() => expect(screen.getByText('LOADING')).toBeTruthy())
    })
  })

  it('signed out reaches welcome, not onboarding', async () => {
    seed({ authed: false })
    await renderRouter(routes, { initialUrl: '/' })
    await waitFor(() => expect(screen.getByText('WELCOME')).toBeTruthy())
  })
})
