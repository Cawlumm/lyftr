import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { createWorkoutOutbox, type StorageAdapter } from '@lyftr/shared'
import { useFinished } from './finished'
import { useAuthStore, useServerStore, useTrainingHistory, useWorkoutOutbox, useWorkoutSession } from './lyftr'
import { daysTrained, keepDaysTrained } from './weekOnPhone'
import { useWorkoutOutcome } from './workoutOutcome'
import { finishWorkout, runFinish, FINISH_WAIT_MS, type FinishDeps } from './finishWorkout'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

// A fake of what runFinish talks to. `attempt` is the lever: resolve it, reject it, or leave it
// hanging, which is gym wifi that accepts the connection and never answers.
const make = (attempt: () => Promise<any>, enqueue: () => Promise<void> = async () => {}) => {
  const session = { name: 'Push', client_id: 'cid-1', started_at: '2026-12-10T10:00:00.000Z', exercises: [] }
  const cancelSession = jest.fn()
  const setOutcome = jest.fn()
  const remove = jest.fn(async () => {})
  const enqueueFn = jest.fn(enqueue)
  const deps: FinishDeps = {
    session: () => ({ session: session as any, buildPayload: () => ({ name: 'Push', client_id: 'cid-1', duration: 60 }), cancelSession }),
    outbox: { enqueue: enqueueFn, attempt: jest.fn(attempt), remove },
    identity: () => ({ userId: 7, serverUrl: 'https://s.example' }),
    setOutcome,
    now: () => new Date('2026-12-10T11:00:00.000Z'),
  }
  return { deps, cancelSession, setOutcome, remove, enqueue: enqueueFn }
}

const memoryStorage = (): StorageAdapter => {
  const store = new Map<string, string>()
  return {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => { store.set(key, value) },
    remove: async (key) => { store.delete(key) },
  }
}

beforeEach(() => { jest.useFakeTimers() })
afterEach(() => { jest.useRealTimers() })

describe('runFinish', () => {
  it('refuses to finish a session that belongs to another account', async () => {
    const t = make(async () => ({ outcome: 'sent', workout: { id: 1 } }))
    const base = t.deps.session()
    t.deps.session = () => ({ ...base, session: { ...base.session!, owner: { user_id: 8, server_url: 'https://s.example' } } })
    await expect(runFinish(t.deps)).rejects.toThrow()
    t.deps.session = () => ({ ...base, session: { ...base.session!, owner: { user_id: 7, server_url: 'https://other.example' } } })
    await expect(runFinish(t.deps)).rejects.toThrow()
    expect(t.enqueue).not.toHaveBeenCalled()
    expect(t.cancelSession).not.toHaveBeenCalled()
  })

  it('leaves alone a session another account brought in during the wait', async () => {
    const t = make(async () => ({ outcome: 'sent', workout: { id: 1 } }))
    const base = t.deps.session()
    let calls = 0
    t.deps.session = () => (calls++ === 0 ? base : { ...base, session: { ...base.session!, client_id: 'cid-other' } })
    await expect(runFinish(t.deps)).resolves.toBe('saved')
    expect(t.cancelSession).not.toHaveBeenCalled()
  })

  it('an answer in time is today\'s save', async () => {
    const t = make(async () => ({ outcome: 'sent', workout: { id: 42, progression: undefined } }))
    await expect(runFinish(t.deps)).resolves.toBe('saved')
    expect(t.setOutcome).toHaveBeenCalledWith({ kind: 'saved', workoutId: 42, clientId: 'cid-1', progression: undefined })
    expect(t.cancelSession).toHaveBeenCalled()
    expect(t.enqueue).toHaveBeenCalledWith(expect.objectContaining({ client_id: 'cid-1', user_id: 7, state: 'pending', attempts: 0 }))
  })

  it('no answer in 4 s queues the workout and clears the session', async () => {
    const t = make(() => new Promise(() => {}))
    const done = runFinish(t.deps)
    await jest.advanceTimersByTimeAsync(FINISH_WAIT_MS - 1)
    expect(t.cancelSession).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(1)
    await expect(done).resolves.toBe('queued')
    expect(t.setOutcome).toHaveBeenCalledWith({ kind: 'queued', clientId: 'cid-1' })
    expect(t.cancelSession).toHaveBeenCalled()
    expect(t.remove).not.toHaveBeenCalled()
  })

  // Through the real outbox, so the verdict on the 402 is the one the app will reach.
  it('a 402 leaves a Not uploaded row', async () => {
    const lapsed = { response: { status: 402, data: { error: 'Your plan has ended.', code: 'SUBSCRIPTION_REQUIRED' } } }
    const identity = () => ({ userId: 7, serverUrl: 'https://s.example' })
    const send = jest.fn(async () => { throw lapsed })
    const outbox = createWorkoutOutbox(memoryStorage(), {
      send,
      probe: async () => ({ ok: true as const, info: { name: 'lyftr', version: '1', workout_client_id: true } }),
      identity,
    })
    const t = make(async () => ({ outcome: 'sent' }))
    await expect(runFinish({ ...t.deps, outbox: outbox.getState(), identity })).resolves.toBe('queued')
    expect(send).toHaveBeenCalledTimes(1)
    expect(t.setOutcome).toHaveBeenCalledWith({ kind: 'queued', clientId: 'cid-1' })
    expect(t.cancelSession).toHaveBeenCalled()
    expect(outbox.getState().entries).toEqual([
      expect.objectContaining({ client_id: 'cid-1', state: 'pending', last_error: 'Your plan has ended.' }),
    ])
  })

  it('a refusal from our server keeps the session, removes the entry and throws', async () => {
    const refusal = { response: { status: 422, data: { error: 'bad', code: 'X' } } }
    const t = make(async () => ({ outcome: 'rejected', error: refusal }))
    await expect(runFinish(t.deps)).rejects.toBe(refusal)
    expect(t.remove).toHaveBeenCalledWith('cid-1')
    expect(t.cancelSession).not.toHaveBeenCalled()
    expect(t.setOutcome).not.toHaveBeenCalled()
  })

  it('a workout already saved and deleted says so instead of claiming it is queued', async () => {
    const gone = { response: { status: 410, data: { error: 'That workout was deleted.', code: 'WORKOUT_DELETED' } } }
    const t = make(async () => ({ outcome: 'gone', error: gone }))
    await expect(runFinish(t.deps)).rejects.toBe(gone)
    expect(t.setOutcome).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'queued' }))
    expect(t.cancelSession).not.toHaveBeenCalled()
  })

  it('a failed write to the outbox keeps the session and never sends', async () => {
    const t = make(async () => ({ outcome: 'sent', workout: { id: 1 } }), async () => { throw new Error('disk full') })
    await expect(runFinish(t.deps)).rejects.toThrow('disk full')
    expect(t.deps.outbox.attempt).not.toHaveBeenCalled()
    expect(t.cancelSession).not.toHaveBeenCalled()
  })

  it('an answer that is not a verdict (502, 401) queues without waiting out the clock', async () => {
    const t = make(async () => ({ outcome: 'retry', error: { response: { status: 502 } } }))
    await expect(runFinish(t.deps)).resolves.toBe('queued')
    expect(t.cancelSession).toHaveBeenCalled()
  })
})

describe('the finish page', () => {
  const start = (before: number | undefined, known: number | null) => {
    useAuthStore.setState({ user: { id: 7, email: 'a@b.c', created_at: '' }, isAuthenticated: true })
    useTrainingHistory.setState({ finished: known })
    useFinished.getState().clear()
    const set = { set_number: 1, target_reps: 10, target_weight: 0, actual_reps: 10, actual_weight: 0, completed: true }
    useWorkoutSession.setState({
      session: {
        name: 'P', client_id: 'cid-9', started_at: '2026-12-21T17:00:00.000Z', tz_offset_minutes: -300, finished_before: before,
        plan: { day_name: 'A', next_day_name: 'B' }, exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'X' } as never, notes: '', sets: [set] }],
      },
    })
    // No answer that settles it: the workout stays on the phone.
    const attempt = jest.fn(async () => ({ outcome: 'retry', error: {} }))
    useWorkoutOutbox.setState({ enqueue: async () => {}, attempt, remove: async () => {} } as never)
  }

  it('hands the screen what it shows from the phone alone, and drops the list\'s toast', async () => {
    start(0, 0)
    await expect(finishWorkout()).resolves.toBe('queued')
    expect(useFinished.getState().finish).toMatchObject({ day: '2026-12-21', nextDayName: 'B', clientId: 'cid-9', recap: { sets: 1, share: 'all' }, first: true, name: 'A' })
    // This session's set is on today's peg, with no request for it.
    expect(useFinished.getState().finish?.week.find((d) => d.day === '2026-12-21')).toMatchObject({ how: 'done', groups: [1] })
    expect(useWorkoutOutcome.getState().outcome).toBeNull()
    expect(useTrainingHistory.getState().finished).toBe(1)
    // Still in sight under the page that is about to open, and gone after a relaunch.
    expect(useWorkoutSession.getState().session?.client_id).toBe('cid-9')
    expect(await mockAsyncStorage.getItem('lyftr_active_session')).toBeNull()
  })

  it('has the days trained from the phone, though Home was never open, and only its own account\'s', async () => {
    const owner = { user_id: 7, server_url: useServerStore.getState().serverUrl }
    const days = ['2026-12-16', '2026-12-18']
    await keepDaysTrained(owner, days)
    start(2, 2)
    await finishWorkout()
    expect(useFinished.getState().finish?.trained).toEqual(days)
    expect(await daysTrained(owner)).toEqual([...days, '2026-12-21'])
    await keepDaysTrained({ ...owner, user_id: 8 }, days)
    start(2, 2)
    await finishWorkout()
    expect(useFinished.getState().finish?.trained).toBeNull()
  })

  it('takes the server\'s suggested targets to the screen, since the toast that offers them is dropped', async () => {
    start(0, 0)
    const progression = { program_id: 5, program_name: 'P', count: 2 }
    useWorkoutOutbox.setState({ attempt: async () => ({ outcome: 'sent', result: {}, workout: { id: 1, progression } }) } as never)
    await expect(finishWorkout()).resolves.toBe('saved')
    expect(useFinished.getState().finish?.progression).toEqual(progression)
  })

  it.each([
    ['the second', 1, 1],
    ['one started first but finished after another', 0, 1],
    ['an unknown history', undefined, null],
  ])('%s gets the page too, and is not called a first', async (_name, before, known) => {
    start(before, known)
    await finishWorkout()
    expect(useFinished.getState().finish).toMatchObject({ first: false, recap: { sets: 1 } })
    expect(useWorkoutOutcome.getState().outcome).toBeNull()
  })
})
