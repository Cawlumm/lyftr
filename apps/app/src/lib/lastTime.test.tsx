import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'

jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn() } }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

import { createElement } from 'react'
import { render, screen } from '@testing-library/react-native'
import type { OutboxEntry, ProgramDay, Program } from '@lyftr/shared'
import { ActiveExerciseCard } from '../components/workouts/ActiveExerciseCard'
import { client, useAuthStore, useLastSets, useServerStore, useSettingsStore, useWorkoutOutbox, useWorkoutSession } from './lyftr'
import { newSessionExercise } from './sessionExercise'
import { startProgramDay } from './startProgramDay'
import { applyRestOnToggle } from './restOnSetToggle'
import { useUnitAsk } from './useUnitKnown'

const exercise = { id: 1, name: 'Bench', instructions: ['Lift.'] } as never
const last = (weight: number) => ({ exercise_id: 1, started_at: '2026-03-01T10:00:00Z', sets: [{ reps: 8, weight, duration: 0, distance: 0 }] })
const queued = (user_id: number) => ({
  kind: 'workout.create', state: 'pending', client_id: 'a', user_id, server_url: 'https://one.example',
  payload: { started_at: '2026-03-03T10:00:00Z', exercises: [{ exercise_id: 1, sets: [{ reps: 5, weight: 200 }] }] },
}) as unknown as OutboxEntry
const weightOfNewRow = () => newSessionExercise(exercise).sets[0].actual_weight

beforeEach(() => {
  useAuthStore.setState({ isHydrated: true, isAuthenticated: true, user: { id: 1 } as never })
  useServerStore.setState({ isHydrated: true, serverUrl: 'https://one.example' })
  useWorkoutOutbox.setState({ entries: [] })
  useLastSets.setState({ last: { 1: last(185) } })
})

it('starts a program day without weights from last time', () => {
  const day = { id: 2, name: 'A', exercises: [{ exercise_id: 1, exercise, sets: [{ id: 9, set_number: 1, target_reps: 10, target_weight: 0 }] }] } as unknown as ProgramDay
  startProgramDay({ id: 3, name: 'Plan', days: [day] } as unknown as Program, day)
  expect(useWorkoutSession.getState().session?.exercises[0].sets[0]).toMatchObject({ actual_weight: 185, actual_reps: 10 })
})

it('takes a workout still waiting to upload as the last time, only for its own account', () => {
  expect(weightOfNewRow()).toBe(185)
  useWorkoutOutbox.setState({ entries: [queued(2)] })
  expect(weightOfNewRow()).toBe(185)
  useWorkoutOutbox.setState({ entries: [queued(1)] })
  expect(weightOfNewRow()).toBe(200)
})

it('writes last time under the set, and nothing in an unknown unit', async () => {
  const noop = jest.fn()
  const card = createElement(ActiveExerciseCard, {
    index: 0, ex: newSessionExercise(exercise), isActive: true, isLast: true, wUnit: 'lb', weightUnit: 'lbs' as const,
    onCardLayout: noop, onRemoveExercise: noop, onNotesChange: noop, onAddSet: noop, onRemoveSet: noop, onSetWarmup: noop,
    onSetRpe: noop, onUpdateSet: noop, onCompleteSet: noop, onJumpToExercise: noop, onRequestFinish: noop,
  })
  useSettingsStore.setState({ loaded: true, loadFailed: false })
  const view = await render(card)
  expect(screen.getByTestId('last-time')).toHaveTextContent('Last time 185 lb × 8')
  await view.rerender(createElement(ActiveExerciseCard, { ...card.props, wUnit: '' }))
  expect(screen.queryByTestId('last-time')).toBeNull()
})

const settle = () => new Promise<void>((r) => setTimeout(r, 0))

it.each([
  ['account', () => useAuthStore.setState({ user: { id: 2 } as never })],
  ['server', () => useServerStore.setState({ serverUrl: 'https://two.example' })],
])('does not learn an upload answered after the %s changed', async (_, change) => {
  jest.spyOn(client.exerciseAPI, 'lastSets').mockRejectedValue(new Error('offline'))
  jest.spyOn(client.workoutAPI, 'create').mockImplementation(async () => {
    change()
    return { id: 5 } as never
  })
  const entry = { ...queued(1), client_id: `late-${_}`, session: { name: 'T', exercises: [] }, attempts: 0, queued_at: '2026-03-03T11:00:00Z' } as never
  await useWorkoutOutbox.getState().enqueue(entry)
  await useWorkoutOutbox.getState().attempt(`late-${_}`)
  await settle()
  await settle()
  expect(client.workoutAPI.create).toHaveBeenCalled()
  expect(useLastSets.getState().last[1]?.sets[0].weight).not.toBe(200)
  jest.restoreAllMocks()
})

it('fills a running workout when the first copy arrives', async () => {
  useLastSets.getState().forget()
  await settle()
  useWorkoutSession.getState().startSession('T', [newSessionExercise(exercise)])
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].actual_weight).toBe(0)
  jest.spyOn(client.exerciseAPI, 'lastSets').mockResolvedValue({ user_id: 1, exercises: [last(185)] })
  await useLastSets.getState().sync()
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].actual_weight).toBe(185)
  jest.restoreAllMocks()
})

it('asks for the unit instead of ticking a filled weight nobody saw', () => {
  useSettingsStore.setState({ loaded: false, loadFailed: false, assumedUnit: null })
  useUnitAsk.getState().ask(false)
  useWorkoutSession.getState().startSession('T', [newSessionExercise(exercise)])
  expect(applyRestOnToggle(0, 0)).toBe(true)
  expect(useUnitAsk.getState().asking).toBe(true)
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].completed).toBe(false)
  useSettingsStore.setState({ loaded: true })
  expect(applyRestOnToggle(0, 0)).toBe(false)
  expect(useWorkoutSession.getState().session!.exercises[0].sets[0].completed).toBe(true)
})
