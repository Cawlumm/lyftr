import '../testing/phoneSwitchOn'
import { act, render, screen, waitFor } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import axios from 'axios'
import { i18n } from '@lyftr/shared'
import { storage } from './storage'
import { DEMO_URL } from './demo'
import { client, editQueues, flushOutbox, useAuthStore, useServerStore, useSettingsStore, useWorkoutOutbox } from './lyftr'
import Home from '../../app/(tabs)/index'
import Train from '../../app/(tabs)/programs/index'
import Food from '../../app/(tabs)/nutrition/index'
import Settings from '../../app/(tabs)/settings/index'

jest.mock('expo-router', () => {
  const { useEffect } = require('react')
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn(), canGoBack: () => false },
    useLocalSearchParams: () => ({}),
    useGlobalSearchParams: () => ({}),
    useIsFocused: () => true,
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
    useNavigation: () => ({ getParent: () => undefined, addListener: () => () => {}, setOptions: () => {} }),
    usePathname: () => '/',
    useSegments: () => [],
  }
})
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('expo-secure-store', () => {
  const m = new Map<string, string>()
  return {
    getItemAsync: async (k: string) => m.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { m.set(k, v) },
    deleteItemAsync: async (k: string) => { m.delete(k) },
  }
})
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: View }
})

// A made-up phone: every function the client has, answering with next to nothing.
const mockAsked: string[] = []
jest.mock('../phone', () => {
  const answers: Record<string, unknown> = {
    'userAPI.getSettings': { weight_unit: 'lbs', onboarded_at: 'x', days_per_week: 3, calorie_target: 0, protein_target: 0, carb_target: 0, fat_target: 0 },
    'foodAPI.stats': { date: '', total_calories: 0, total_protein: 0, total_carbs: 0, total_fat: 0, total_fiber: 0, workout_count: 0 },
    'foodAPI.usual': { user_id: 1, usual: [], yesterday: [], own: [] },
    'statsAPI.bests': { user_id: 1, exercises: [] },
    'exerciseAPI.lastSets': { user_id: 1, exercises: [] },
    'weightAPI.stats': null,
  }
  const group = (name: string) => new Proxy({} as Record<string, unknown>, {
    get: (made, method: string) => (made[method] ??= async () => {
      mockAsked.push(`${name}.${method}`)
      return `${name}.${method}` in answers ? answers[`${name}.${method}`] : []
    }),
  })
  const groups: Record<string, unknown> = {}
  const backend = new Proxy(groups, { get: (made, name: string) => (made[name] ??= group(name)) })
  const person = { id: 1, email: '', created_at: '2026-01-01T00:00:00Z' }
  return {
    phone: {
      find: jest.fn(async () => null),
      start: jest.fn(async () => person),
      rest: jest.fn(async () => {}),
      erase: jest.fn(async () => {}),
      backend: () => backend,
      info: { name: 'phone', version: '1.0.0', program_edits: true, workout_client_id: true, log_client_id: true },
    },
  }
})

const fakePhone = () => jest.requireMock('../phone').phone as { find: jest.Mock; rest: jest.Mock }

// Nothing may leave the phone: every request fails, and is written down.
const requests: string[] = []
const refuse = async (config: { url?: string }) => {
  requests.push(String(config.url))
  throw new Error(`no request may be made: ${config.url}`)
}
axios.defaults.adapter = refuse as never
client.api.defaults.adapter = refuse as never

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })

beforeAll(async () => {
  await i18n.changeLanguage('en')
  await useServerStore.getState().hydrate()
  await useAuthStore.getState().hydrate()
})
beforeEach(() => { requests.length = 0; mockAsked.length = 0 })

const onThePhone = async () => {
  await act(async () => { await useAuthStore.getState().enterPhone() })
  await act(async () => { await useSettingsStore.getState().fetch() })
}
const leave = () => act(async () => { if (useAuthStore.getState().place === 'phone') await useAuthStore.getState().logout() })
afterEach(leave)

it.each([['Home', Home], ['Train', Train], ['Food', Food], ['Settings', Settings]])(
  '%s loads from the phone without one request', async (_name, Page) => {
    await onThePhone()
    await render(<Page />)
    await settle()
    await settle()
    expect(screen.toJSON()).toBeTruthy()
    expect(mockAsked.length).toBeGreaterThan(0)
    expect(requests).toEqual([])
  })

it('deleting through the replaced functions reaches the phone', async () => {
  await onThePhone()
  const removed = jest.spyOn(editQueues, 'remove')
  await client.programAPI.delete(3)
  await client.workoutAPI.delete(4)
  expect(mockAsked).toEqual(expect.arrayContaining(['programAPI.delete', 'workoutAPI.delete']))
  expect(removed).toHaveBeenCalledWith('program', 3)
  expect(removed).toHaveBeenCalledWith('workout', 4)
  expect(requests).toEqual([])
})

it('signing in to the demo from the phone stays on the demo', async () => {
  const bases: string[] = []
  const answer = async (config: { baseURL?: string }) => {
    bases.push(String(config.baseURL))
    const data = { token: 't', refresh_token: 'r', user: { id: 5, email: 'demo@lyftr.local' } }
    return { data: { data }, status: 200, statusText: 'OK', headers: {}, config }
  }
  await onThePhone()
  client.api.defaults.adapter = answer as never
  await act(async () => { await useServerStore.getState().enterDemo() })
  await act(async () => { await useAuthStore.getState().login('demo@lyftr.local', 'password') })
  await settle()

  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, place: 'server' })
  expect(useServerStore.getState()).toMatchObject({ demo: true, serverUrl: DEMO_URL })
  expect(await storage.get('demo')).toBe('1')
  expect(bases.length).toBeGreaterThan(0)
  expect(bases.filter((base) => !base.startsWith(DEMO_URL))).toEqual([])

  await act(async () => { await useAuthStore.getState().logout() })
  await settle()
  expect(useServerStore.getState().demo).toBe(false)
  client.api.defaults.adapter = refuse as never
})

it('a workout waiting for a server stays on the phone, and goes out once back there', async () => {
  const server = 'https://lyftr.example.com'
  await act(async () => { await useServerStore.getState().setServerUrl(server) })
  await storage.set('access_token', 'tok')
  await storage.set('user', JSON.stringify({ id: 1, email: 'a@b.c' }))
  await useWorkoutOutbox.getState().enqueue({
    kind: 'workout.create', client_id: 'w-1', user_id: 1, server_url: server, state: 'pending', attempts: 0,
    queued_at: '2026-01-01T11:00:00Z', session: { name: 'Legs', started_at: '2026-01-01T10:00:00Z', exercises: [] },
    payload: { name: 'Legs', client_id: 'w-1', started_at: '2026-01-01T10:00:00Z', exercises: [] },
  } as never)
  expect(useWorkoutOutbox.getState().entries).toHaveLength(1)

  await onThePhone()
  await act(async () => { await flushOutbox(true) })
  await settle()
  expect(mockAsked).not.toContain('workoutAPI.create')
  expect(useWorkoutOutbox.getState().entries).toHaveLength(1)
  expect(requests).toEqual([])

  await leave()
  expect(useServerStore.getState().serverUrl).toBe(server)

  // Back on the server: it answers now.
  const sent: string[] = []
  const answer = async (config: { url?: string; method?: string }) => {
    if (config.method === 'post' && config.url === '/workouts') sent.push(config.url)
    const data = String(config.url).endsWith('/info') ? { name: 'Lyftr', version: '1', workout_client_id: true } : { id: 9 }
    return { data: { data }, status: 200, statusText: 'OK', headers: {}, config }
  }
  axios.defaults.adapter = answer as never
  client.api.defaults.adapter = answer as never
  await act(async () => { useAuthStore.setState({ isAuthenticated: true, user: { id: 1, email: 'a@b.c' } as never, place: 'server' }) })
  await settle()
  await act(async () => { await flushOutbox(true) })
  await settle()
  expect(sent).toHaveLength(1)
  expect(useWorkoutOutbox.getState().entries).toHaveLength(0)
  expect(fakePhone().rest).toHaveBeenCalled()
})
