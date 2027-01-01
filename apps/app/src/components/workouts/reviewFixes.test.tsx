import { useState } from 'react'
import { BackHandler, Platform } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { i18n, type ActiveSession, type Program } from '@lyftr/shared'
import StartWorkout from '../../../app/(tabs)/workouts/start'
import { useFinished, type Finished } from '../../lib/finished'
import { useBests, useSettingsStore, useWorkoutSession, client } from '../../lib/lyftr'
import { startProgramDay } from '../../lib/startProgramDay'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import * as finishModule from '../../lib/finishWorkout'
import { NumberLine } from '../ui/NumberLine'
import { numberRule } from '../ui/numberRule'
import { PadKeys, usePad } from '../ui/Pad'
import { TextSheet } from '../ui/TextSheet'
import { FinishScreen } from './FinishScreen'
import { GymModeWorkout } from './GymModeWorkout'
import { GymExercisesSheet } from './GymExercisesSheet'
import { SHEET_CLOSE_MAX_MS } from '../ui/Sheet'

let mockPath = '/workouts/active'
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: jest.fn() },
  usePathname: () => mockPath,
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
  Redirect: () => null,
}))
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))
// Stands for the view that gives way to the keyboard, to see what is inside it.
jest.mock('../ui/KeyboardAvoid', () => ({
  useKeyboardUp: () => false,
  KeyboardAvoid: ({ children }: { children: unknown }) => {
    const { View: Box } = require('react-native')
    return <Box testID="keyboard-avoid">{children}</Box>
  },
}))

const row = (id: number, name: string, sets: number, over: object = {}, exercise: object = {}) => ({
  exercise_id: id,
  exercise: { id, name, muscle_group: 'chest', secondary_muscles: [], category: 'strength', equipment: 'barbell', description: '', ...exercise },
  notes: '', rest_seconds: 90,
  sets: Array.from({ length: sets }, (_, i) => ({ set_number: i + 1, target_reps: 8, target_weight: 100, actual_reps: 8, actual_weight: 100, completed: false, ...over })),
})
const running = (rows = [row(1, 'Bench Press', 3)]) =>
  useWorkoutSession.setState({ session: { name: 'Push A', started_at: '2026-12-21T10:00:00Z', tz_offset_minutes: 0, exercises: rows } as ActiveSession, gymPhase: 'exercise', gymExIdx: 0, gymSetIdx: 0 })
const state = () => useWorkoutSession.getState()
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms) })
const layout = (value: 'gym' | 'list') => useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, workout_layout: value } }))

beforeEach(async () => {
  jest.useFakeTimers()
  mockPath = '/workouts/active'
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ loaded: true, loadFailed: false, settings: { ...settings, rest_enabled: true, weight_unit: 'lbs', workout_layout: 'gym', less_motion: false } }))
  useBests.setState({ bests: null, sync: async () => {} })
  jest.spyOn(client.programAPI, 'list').mockResolvedValue([])
})
afterEach(async () => {
  await act(async () => { state().cancelSession(); useFinished.getState().clear(); useWorkoutOutcome.getState().clear() })
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('a running workout is not written over', () => {
  it('Empty workout leads to it', async () => {
    running()
    await render(<StartWorkout />)
    await fireEvent.press(screen.getByText('Empty workout'))
    expect(state().session!.name).toBe('Push A')
    expect(state().session!.exercises).toHaveLength(1)
  })

  it('and so does a program day', async () => {
    running()
    const day = { id: 2, name: 'Pull A', exercises: [] }
    startProgramDay({ id: 1, name: 'PPL', days: [day] } as unknown as Program, day as never)
    expect(state().session!.name).toBe('Push A')
  })

  it('Discard on the Start page asks first', async () => {
    running([row(1, 'Bench Press', 3, { completed: true })])
    await render(<StartWorkout />)
    await fireEvent.press(screen.getByText('Discard'))
    expect(state().session).not.toBeNull()
    expect(screen.getByText('The 3 sets you did go with it.')).toBeTruthy()
    await fireEvent.press(screen.getAllByText('Discard').at(-1)!)
    expect(state().session).toBeNull()
  })
})

it('Remove set in Set options removes the set', async () => {
  running()
  layout('list')
  await render(<GymModeWorkout />)
  await fireEvent.press(screen.getByLabelText('Options, Set 2, Bench Press'))
  await fireEvent.press(screen.getByRole('button', { name: 'Remove set' }))
  await wait(SHEET_CLOSE_MAX_MS)
  expect(state().session!.exercises[0].sets).toHaveLength(2)
})

it('a double tap on the last set does not end the workout', async () => {
  const finish = jest.spyOn(finishModule, 'finishWorkout').mockReturnValue(new Promise(() => {}))
  running([row(1, 'Bench Press', 1)])
  await render(<GymModeWorkout />)
  const button = screen.getByTestId('gym-main-button')
  await fireEvent.press(button)
  await wait(120)
  await fireEvent.press(button)
  expect(finish).not.toHaveBeenCalled()
  await wait(700)
  await fireEvent.press(button)
  expect(finish).toHaveBeenCalledTimes(1)
})

describe('a tick in the list asks what the main button asks', () => {
  it('starts a hold that has no time, rather than saving none', async () => {
    running([row(1, 'Plank', 2, { target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0 }, { tracking_type: 'time' })])
    layout('list')
    await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Complete set 2, Plank'))
    const set = state().session!.exercises[0].sets[1]
    expect(set.completed).toBe(false)
    expect(set.timer_started_at).toBeTruthy()
  })

  it('does not tick a lift with no numbers', async () => {
    running([row(1, 'Bench Press', 1, { target_reps: 0, target_weight: 0, actual_reps: 0, actual_weight: 0 })])
    layout('list')
    await render(<GymModeWorkout />)
    await fireEvent.press(screen.getByLabelText('Complete set 1, Bench Press'))
    expect(state().session!.exercises[0].sets[0].completed).toBe(false)
  })
})

it('leaves Android\'s back to a page opened from How to', async () => {
  const listeners = new Set<() => boolean | null | undefined>()
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, f: () => boolean) => {
    listeners.add(f)
    return { remove: () => listeners.delete(f) }
  }) as never)
  running()
  state().setGymState('exercise-info', 0, 0)
  const view = await render(<GymModeWorkout />)
  expect(listeners.size).toBe(2)
  mockPath = '/workouts/exercise/1/edit'
  await view.rerender(<GymModeWorkout key="same" />)
  expect(listeners.size).toBe(0)
})

it('a time is typed as a time, and reads as one while it is typed', async () => {
  let saved = '90'
  function Sheet() {
    const [value, setValue] = useState('90')
    const pad = usePad(['rest'])
    return (
      <>
        <NumberLine rule={numberRule('rest')} value={value} onChange={(v) => { saved = v; setValue(v) }} name="rest" unit="" pad={pad} id="rest" />
        <PadKeys pad={pad} />
      </>
    )
  }
  await render(<Sheet />)
  await fireEvent.press(screen.getByLabelText(/1:30/))
  const field = () => screen.getByLabelText('rest')
  // It was "90": the seconds.
  expect(field().props.accessibilityValue.text).toBe('1:30')
  for (const key of ['2', '0', '0']) await fireEvent.press(screen.getByRole('button', { name: key }))
  expect(field().props.accessibilityValue.text).toBe('2:00')
  expect(saved).toBe('120')
})

it('a sheet\'s field stands inside the view that gives way to the keyboard', async () => {
  await render(<TextSheet open title="Rename" value="Push A" onClose={() => {}} onSave={() => {}} />)
  const field = screen.getByDisplayValue('Push A')
  let node = field.parent
  while (node && node.props.testID !== 'keyboard-avoid') node = node.parent
  expect(node).toBeTruthy()
})

it('the finish page takes its own upload\'s answer, not another workout\'s', async () => {
  const ask = jest.spyOn(client.workoutAPI, 'summary').mockResolvedValue({ bests: [] } as never)
  useFinished.getState().set({ first: false, name: 'Push A', recap: { exercises: 1, sets: 1, planned: 1, minutes: 1, share: 'all', missed: false }, day: '2026-12-21', nextDayName: null, weighted: false, clientId: 'wednesday', bests: 1, plates: [], week: [], trained: null, weeksHeld: null } as Finished)
  await render(<FinishScreen />)
  await act(async () => useWorkoutOutcome.getState().setOutcome({ kind: 'saved', workoutId: 7, clientId: 'monday' }))
  expect(ask).not.toHaveBeenCalled()
  await act(async () => useWorkoutOutcome.getState().setOutcome({ kind: 'saved', workoutId: 8, clientId: 'wednesday' }))
  expect(ask).toHaveBeenCalledWith(8)
})

it('the exercise sheet\'s pictures are in the sky\'s colours, as the picker\'s are', async () => {
  // Only the web has the catalogue's photos.
  jest.replaceProperty(Platform, 'OS', 'web')
  await render(<GymExercisesSheet open="list" exercises={[{ name: 'Bench Press', done: 0, total: 1, finished: false, imageUrl: 'https://x/a.jpg' }]} rowKeys={['1-1']} current={0} onJump={() => {}} onMove={() => {}} onClose={() => {}} onAdd={() => {}} onClosed={() => {}} />)
  expect(screen.getByTestId('sky-picture', { includeHiddenElements: true })).toBeTruthy()
})
