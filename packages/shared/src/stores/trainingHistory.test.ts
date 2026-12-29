import type { SessionOwner, Workout } from '../types'
import { createTrainingHistory } from './trainingHistory'

const workout = (id: number, weight = 0) => ({ id, exercises: [{ exercise_id: id * 10, sets: [{ reps: 8, weight }] }] }) as unknown as Workout
const me: SessionOwner = { user_id: 1, server_url: 'https://s' }

const make = (over: Partial<Parameters<typeof createTrainingHistory>[0]> = {}) =>
  createTrainingHistory({ list: async () => [], owner: () => me, queued: () => 0, ...over })

describe('training history', () => {
  it('is unknown until something answers, and stays so when the read fails', async () => {
    const store = make({ list: async () => { throw new Error('offline') } })
    expect(store.getState().finished).toBeNull()
    await store.getState().refresh()
    expect(store.getState().finished).toBeNull()
    store.getState().noteFinished()
    expect(store.getState().finished).toBeNull()
  })

  it('counts queued workouts, and remembers which exercises had a weight', async () => {
    const store = make({ list: async () => [workout(1, 50), workout(2)], queued: () => 1 })
    await store.getState().refresh()
    expect(store.getState().finished).toBe(3)
    expect([...store.getState().weighted]).toEqual([10])
  })

  it('an answer that left before a finish does not make the next workout the first', async () => {
    const store = make()
    await store.getState().refresh()
    expect(store.getState().finished).toBe(0)
    store.getState().noteFinished()
    store.getState().learn([])
    expect(store.getState().finished).toBe(1)
  })

  it('drops an answer meant for the account before', async () => {
    let who = me
    let answer: (w: Workout[]) => void = () => {}
    const store = make({ owner: () => who, list: () => new Promise((r) => { answer = r }) })
    const read = store.getState().refresh()
    who = { ...me, user_id: 2 }
    store.getState().reset()
    answer([workout(1)])
    await read
    expect(store.getState().finished).toBeNull()
  })
})
