import { dayToInstant, todayStr, utcOffsetMinutes } from '@lyftr/shared'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { useAuthStore, useLogOutbox, useServerStore } from './lyftr'
import { saveFoodLog, saveWeightLog } from './saveLog'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

// The outbox's send is not under test: attempt is held silent so every save queues.
beforeEach(async () => {
  await mockAsyncStorage.clear()
  useAuthStore.setState({ user: { id: 7 } as any, isAuthenticated: true })
  useServerStore.setState({ serverUrl: 'https://s.example' })
  useLogOutbox.setState({ entries: [] })
  jest.spyOn(useLogOutbox.getState(), 'attempt').mockImplementation(() => new Promise(() => {}))
  jest.useFakeTimers()
})
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks() })

const queue = async (p: Promise<any>) => { await jest.advanceTimersByTimeAsync(4000); return p }

describe('saveLog', () => {
  it('a weigh-in freezes the picked day and carries one client_id on the entry and the payload', async () => {
    const saved = await queue(saveWeightLog({ weight: 175, notes: ' hi ', day: '2026-12-08' }))
    expect(saved.status).toBe('queued')
    const [e] = useLogOutbox.getState().entries
    expect(e).toMatchObject({ kind: 'weight.log', user_id: 7, server_url: 'https://s.example', state: 'pending' })
    expect(e.payload).toMatchObject({ weight: 175, notes: 'hi', logged_on: '2026-12-08', client_id: e.client_id })
    expect(typeof e.payload.logged_at).toBe('string')
  })

  it('a food filed today carries the time it was saved, another day its noon', async () => {
    jest.setSystemTime(new Date('2026-12-09T08:05:03.000Z'))
    await queue(saveFoodLog({ food: { name: 'Oats' }, meal: 'breakfast', day: todayStr() }))
    await queue(saveFoodLog({ food: { name: 'Soup' }, meal: 'dinner', day: '2026-12-01' }))
    const [today, earlier] = useLogOutbox.getState().entries.map((e) => e.payload as any)
    expect(today.logged_at).toBe('2026-12-09T08:05:03.000Z')
    expect(today.tz_offset_minutes).toBe(utcOffsetMinutes(today.logged_at))
    expect(earlier.logged_at).toBe(dayToInstant('2026-12-01'))
  })

  it('Edit and retry mints a new client_id and removes the refused entry once the new one is held', async () => {
    await useLogOutbox.getState().enqueue({ kind: 'food.log', client_id: 'old', user_id: 7, server_url: 'https://s.example', payload: { name: 'Oats', meal: 'lunch', logged_at: 'x', logged_on: '2026-12-08', client_id: 'old' }, queued_at: '2026-12-08T10:00:00.000Z', attempts: 1, state: 'rejected' })
    await queue(saveFoodLog({ food: { name: 'Oats' }, meal: 'lunch', day: '2026-12-08', replaces: 'old' }))
    const ids = useLogOutbox.getState().entries.map((e) => e.client_id)
    expect(ids).toHaveLength(1)
    expect(ids[0]).not.toBe('old')
  })

  it('refuses to save when nobody is signed in', async () => {
    useAuthStore.setState({ user: null })
    await expect(saveWeightLog({ weight: 1, day: '2026-12-08' })).rejects.toThrow('not signed in')
  })
})
