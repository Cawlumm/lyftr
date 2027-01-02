// "Change this week" on its pages: who is offered what, what is kept, and what a workout is started with.
import { useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { StyleSheet, Text } from 'react-native'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import { addDays, todayStr, weekStartOf, type Access, type Program } from '@lyftr/shared'
import roles from '@lyftr/shared/src/utils/starterPlans.json'
import { agreed, changeEnds, keptWeek, previewWeek } from '@lyftr/shared/src/pro/week'
import { numbered } from '@lyftr/shared/src/pro/weekDoc'

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default)
let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
  usePathname: () => '/', useLocalSearchParams: () => mockParams,
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (run: () => void) => require('react').useEffect(run, [run]),
}))
let mockAccess: Access
jest.mock('../../shop', () => ({
  shopOwner: () => '7@http://own.test',
  useAccess: () => mockAccess,
  useSentLimits: () => ({ changed_weeks: 2 }),
  useProShown: () => true,
}))

import { router } from 'expo-router'
import { client, useAuthStore, useServerInfo, useServerStore, useSettingsStore, useWorkoutSession } from '../../lib/lyftr'
import { FitScreen, useProgramWeek, useWeekDays } from '.'
import { Wall } from '../program/Wall'
import { changedFor } from './data'
import { agreeWeek, loadFit, undoWeek, useFitStore } from './store'

jest.mock('../../lib/lyftr', () => ({ ...jest.requireActual('../../lib/lyftr'), useServerInfo: jest.fn(() => ({ program_rounds: true })) }))
void useServerInfo

const today = todayStr()
const SOLD: Access = { shop: true, pro: false, record: { status: 'none' } }
const PRO: Access = { shop: true, pro: true, record: null }
const lift = (id: number, exercise_id: number, name: string, muscle_group: string) => ({
  id, exercise_id, rest_seconds: 90, superset_group: null, notes: '',
  exercise: { id: exercise_id, uid: `e${exercise_id}`, name, muscle_group, equipment: 'barbell', category: 'strength', secondary_muscles: [], description: '' },
  sets: [1, 2, 3, 4].map((n) => ({ id: id * 10 + n, set_number: n, target_reps: 8, target_weight: 200 })),
})
const program = {
  id: 5, name: 'Mine', current_day_index: 0, done_day_ids: [], created_at: '2026-01-01T00:00:00Z',
  days: [
    { id: 1, order_index: 0, is_rest_day: false, name: 'Push', exercises: [lift(11, 1, 'Barbell Bench Press - Medium Grip', 'chest')] },
    { id: 2, order_index: 1, is_rest_day: false, name: 'Pull', exercises: [lift(12, 2, 'Bent Over Barbell Row', 'middle-back')] },
    { id: 3, order_index: 2, is_rest_day: false, name: 'Legs', exercises: [lift(13, 3, 'Barbell Squat', 'quadriceps')] },
  ],
} as unknown as Program

/** The same plan with so long a rest that a workout takes about `minutes`. */
const lasting = (minutes: number): Program => ({
  ...program, days: program.days.map((d) => ({ ...d, exercises: d.exercises.map((l) => ({ ...l, rest_seconds: Math.round((minutes * 60) / 4) - 60 })) })),
})

/** The plan's last workout was `ago` days back. */
function lastTrained(ago: number, plan = program) {
  const day = addDays(today, -ago)
  jest.spyOn(client.programAPI, 'get').mockResolvedValue(plan as never)
  jest.spyOn(client.programAPI, 'rounds').mockResolvedValue({ rounds: [{ current: true, began: day, workouts: [{ workout_id: 1, program_day_id: 3, day }] }], more: false } as never)
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([{
    id: 1, started_at: `${day}T12:00:00Z`, tz_offset_minutes: 0,
    exercises: [{ exercise_id: 3, sets: [{ set_number: 1, reps: 8, weight: 200 }] }],
  }] as never)
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
const start = jest.fn()
function Page({ of = program }: { of?: Program }) {
  const page = useProgramWeek(of)
  useEffect(() => { start.mockImplementation(page.start) })
  const day = page.day(program.days[0])
  return <>{page.card}{day ? <Text>{`Day: ${day.name}`}</Text> : null}{day?.content}</>
}
const live = () => (useFitStore.getState().programs[5] ?? []).filter((c) => !c.ended)

beforeEach(async () => {
  jest.clearAllMocks()
  await AsyncStorage.clear()
  mockAccess = PRO
  useAuthStore.setState({ user: { id: 7 } as never, isAuthenticated: true })
  useServerStore.setState({ serverUrl: 'http://own.test' })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, weight_unit: 'lbs', days_per_week: 3 }, fetch: async () => {} }) as never)
  useFitStore.setState({ owner: null, programs: {}, weeks: [], started: {}, left: {} })
  useWorkoutSession.setState({ session: null })
})

it('offers an easier start after two weeks, takes it with one tap, and starts from it', async () => {
  lastTrained(100)
  await render(<Page />)
  await settle()
  expect(screen.getByText('Easier start after a break?')).toBeTruthy()
  await fireEvent.press(screen.getByText('Start easier'))
  await settle()
  expect(screen.queryByText('Easier start after a break?')).toBeNull()
  expect(live().filter((c) => c.step).length).toBeGreaterThan(1)
  expect(start(program.days[0])).toMatchObject({ title: 'Start Push' })
  await act(async () => { start(program.days[0])!.onPress() })
  const [bench] = useWorkoutSession.getState().session!.exercises
  expect(bench.sets).toHaveLength(2)
  expect(bench.sets[0].target_weight).toBeLessThan(160)
  expect(useWorkoutSession.getState().session!.covered_day_ids).toEqual([1])
})

it('leaves it with one tap, for good', async () => {
  lastTrained(20)
  const { unmount } = await render(<Page />)
  await settle()
  await fireEvent.press(screen.getByText('Not now'))
  expect(screen.queryByText('Easier start after a break?')).toBeNull()
  await unmount()
  await render(<Page />)
  await settle()
  expect(screen.queryByText('Easier start after a break?')).toBeNull()
  expect(live()).toEqual([])
})

it('offers nothing after one week, and never sells Pro there', async () => {
  lastTrained(7)
  const first = await render(<Page />)
  await settle()
  expect(screen.queryByText('Easier start after a break?')).toBeNull()
  await first.unmount()
  lastTrained(100)
  mockAccess = SOLD
  await AsyncStorage.setItem('lyftr_fit:7@http://own.test', JSON.stringify({ weeks: ['2026-01-05', '2026-01-12'] }))
  useFitStore.setState({ owner: null })
  await render(<Page />)
  await settle()
  expect(screen.queryByText('Easier start after a break?')).toBeNull()
  expect(screen.getByText('Change this week')).toBeTruthy()
})

it('uses the third week too, and any after it, on a server of one\'s own', async () => {
  lastTrained(8, lasting(50))
  mockParams = { program: '5', kind: 'time' }
  mockAccess = { shop: false, pro: true, record: null }
  await AsyncStorage.setItem('lyftr_fit:7@http://own.test', JSON.stringify({ weeks: ['2026-01-05', '2026-01-12', '2026-01-19'] }))
  useFitStore.setState({ owner: null })
  await render(<FitScreen />)
  await settle()
  await fireEvent.press(screen.getByText('Use this week'))
  await settle()
  expect(router.push).not.toHaveBeenCalled()
  expect(live()).toHaveLength(1)
})

it('uses a shorter week, and asks for Pro at the third', async () => {
  lastTrained(8, lasting(50))
  mockParams = { program: '5', kind: 'time' }
  mockAccess = SOLD
  const first = await render(<FitScreen />)
  await settle()
  await fireEvent.press(screen.getByText('Use this week'))
  await settle()
  expect(router.back).toHaveBeenCalled()
  expect(live()).toHaveLength(1)
  await first.unmount()
  await act(async () => { useFitStore.setState({ weeks: ['2026-01-05', '2026-01-12'] }) })
  await render(<FitScreen />)
  await settle()
  await fireEvent.press(screen.getByText('Use this week'))
  expect(router.push).toHaveBeenCalledWith('/pro?from=week')
})

it('offers only the times that make a workout shorter, and none that changes nothing', async () => {
  mockParams = { program: '5', kind: 'time' }
  lastTrained(8, lasting(50))
  const first = await render(<FitScreen />)
  await settle()
  expect(screen.getByText('30 min')).toBeTruthy()
  expect(screen.getByText('45 min')).toBeTruthy()
  expect(screen.queryByText('60 min')).toBeNull()
  expect(screen.getByRole('button', { name: '45 min', selected: true })).toBeTruthy()
  expect(screen.getAllByText('Fewer sets, to save time.').length).toBeGreaterThan(0)
  await first.unmount()
  lastTrained(8)
  await render(<FitScreen />)
  await settle()
  expect(screen.queryByText('30 min')).toBeNull()
  expect(screen.getByText(/^There is no shorter time to pick: your workouts this week take about \d+ min\.$/)).toBeTruthy()
  expect(screen.queryByText('Use this week')).toBeNull()
  await fireEvent.press(screen.getByText('Leave it'))
  expect(router.back).toHaveBeenCalled()
  expect(live()).toEqual([])
})

it('cannot use another place where the plan is done as it is, and says so', async () => {
  lastTrained(8)
  mockParams = { program: '5', kind: 'place' }
  jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([] as never)
  await render(<FitScreen />)
  await settle()
  for (const there of ['Barbell', 'Bench', 'Squat rack']) await fireEvent.press(screen.getByText(there))
  expect(screen.getByText('Nothing changes: your plan can be done there as it is.')).toBeTruthy()
  await fireEvent.press(screen.getByText('Use this week'))
  await settle()
  expect(live()).toEqual([])
})

it('offers nothing to change in a program without exercises', async () => {
  const empty = { ...program, days: program.days!.map((d) => ({ ...d, exercises: [] })) }
  await render(<Page of={empty} />)
  await settle()
  expect(screen.queryByText('Change this week')).toBeNull()
})

it('does not call a week changed that is as planned', async () => {
  lastTrained(8)
  await act(async () => { await loadFit() })
  const { changes } = previewWeek({ program, wish: { minutes: 45 }, history: [], have: [], gear: { weight_unit: 'lbs' }, today, roles, perWeek: 3 })
  await agreeWeek(5, { changes })
  await render(<Page />)
  await settle()
  expect(screen.queryByText('Changed for this week')).toBeNull()
  expect(screen.getByText('Change this week')).toBeTruthy()
})

it.each([
  ['Pro ends', PRO],
  // Everything is there on a server of one's own, and locked again without Pro on the hosted one.
  ['a server of one\'s own is left', { shop: false, pro: true, record: null } as Access],
])('keeps the week that was agreed to when %s in the middle of it', async (_, before) => {
  mockAccess = before
  lastTrained(8, lasting(50))
  mockParams = { program: '5', kind: 'time' }
  const fit = await render(<FitScreen />)
  await settle()
  await fireEvent.press(screen.getByText('Use this week'))
  await settle()
  await fit.unmount()
  mockAccess = { shop: true, pro: false, record: { status: 'over' } as never }
  await act(async () => { useFitStore.setState({ weeks: ['2026-01-05', '2026-01-12', weekStartOf(today)] }) })
  await render(<Page />)
  await settle()
  expect(screen.getByText('Changed for this week')).toBeTruthy()
  expect(start(program.days[0])?.title).toBe('Start Push')
  await fireEvent.press(screen.getByText('Undo'))
  await settle()
  expect(live()).toEqual([])
})

it('shows the exercises of the changed day, and the plan again after Undo', async () => {
  lastTrained(8)
  mockParams = { program: '5', kind: 'place' }
  jest.spyOn(client.exerciseAPI, 'list').mockResolvedValue([{ id: 9, uid: 'pushups', name: 'Pushups', muscle_group: 'chest', equipment: 'body-only', category: 'strength', secondary_muscles: [], description: '' }] as never)
  const fit = await render(<FitScreen />)
  await settle()
  await fireEvent.press(screen.getByText('Use this week'))
  await settle()
  await fit.unmount()
  await render(<Page />)
  await settle()
  expect(screen.getByText('Day: Push')).toBeTruthy()
  // The plan's lift is no row of the day any more, and the row in its place says so.
  expect(screen.queryByText(/^Barbell Bench Press/)).toBeNull()
  expect(screen.getByText('In place of Barbell Bench Press.')).toBeTruthy()
  // Under the name it is about, not under the figure.
  expect(StyleSheet.flatten(screen.getByText('In place of Barbell Bench Press.').props.style).paddingLeft).toBe(148)
  await fireEvent.press(screen.getByText('Undo'))
  await settle()
  expect(screen.queryByText('Day: Push')).toBeNull()
})

it('keeps a lift at its easier weight that was not done at it, and lets go once it was', async () => {
  const back = addDays(weekStartOf(today), -14)
  const days = [0, 2, 4, 7, 9, 11].map((n) => addDays(back, n))
  const log = (weight: number) => {
    jest.spyOn(client.programAPI, 'get').mockResolvedValue(program as never)
    jest.spyOn(client.programAPI, 'rounds').mockResolvedValue({ rounds: [{ current: false, began: back, workouts: days.map((day, i) => ({ workout_id: i + 1, program_day_id: (i % 3) + 1, day })) }], more: false } as never)
    jest.spyOn(client.workoutAPI, 'list').mockResolvedValue(days.map((day, i) => ({
      id: i + 1, started_at: `${day}T12:00:00Z`, tz_offset_minutes: 0,
      exercises: [{ exercise_id: (i % 3) + 1, sets: [{ set_number: 1, reps: 8, weight: i % 3 ? 200 : weight }] }],
    })) as never)
  }
  const { changes } = previewWeek({
    program: numbered(program), wish: {}, history: [{ started_at: `${addDays(back, -21)}T12:00:00Z`, tz_offset_minutes: 0, program_id: 5, program_day_id: 1, exercises: [] }],
    have: [], gear: { weight_unit: 'lbs' }, today: back, roles, perWeek: 3,
  })
  const kept = { programs: { 5: agreed([], { changes }, back, `${back}T09:00:00.000Z`) } }
  for (const [weight, title] of [[120, 'Day: Push'], [180, null]] as const) {
    await AsyncStorage.setItem('lyftr_fit:7@http://own.test', JSON.stringify(kept))
    useFitStore.setState({ owner: null })
    log(weight)
    const page = await render(<Page />)
    await settle(); await settle()
    if (title) {
      expect(screen.getByText(title)).toBeTruthy()
      await act(async () => { start(program.days[0])!.onPress() })
      expect(useWorkoutSession.getState().session!.exercises[0].sets.map((x) => x.target_weight)).toEqual([180, 180, 180, 180])
      useWorkoutSession.setState({ session: null })
      expect(live().length).toBeGreaterThan(0)
    } else {
      expect(screen.queryByText(/^Day:/)).toBeNull()
      expect(live().filter((c) => c.step)).toEqual([])
    }
    await page.unmount()
  }
})

it('counts the days of the changed week wherever the next workout is named', async () => {
  lastTrained(8)
  await act(async () => { await loadFit() })
  await agreeWeek(5, { changes: [{ from: today, to: changeEnds(today), kind: ['days'], days: [], week_days: 2 }] })
  const { result } = await renderHook(() => useWeekDays([today], 3))
  expect(result.current).toBe(2)
  await act(async () => { await undoWeek(5) })
  expect(result.current).toBe(3)
})

it('shows every day a workout stood for as trained in its round', async () => {
  const workouts = [{ workout_id: 1, program_day_id: 2, day: '2026-01-05', covered_day_ids: [1, 2] }, { workout_id: 2, program_day_id: 3, day: '2026-01-07' }]
  await render(<Wall program={{ ...program, days: program.days.map((d) => ({ ...d, key: String(d.id) })) } as never} rounds={[{ began: '2026-01-05', current: false, workouts }]} picked="1" onPick={() => {}} />)
  expect(screen.getByLabelText(/Push, Pull, Legs/)).toBeTruthy()
})

it('shows the plan again for the next round once every changed workout is done', async () => {
  const gear = { weight_unit: 'lbs' as const }
  const { changes } = previewWeek({ program, wish: { days: 1 }, history: [], have: [], gear, today, roles, perWeek: 3 })
  const held = agreed([], { changes }, today, `${today}T00:00:00.000Z`)
  const week = (done: number[]) => keptWeek(program, held, new Set(done), gear, today)
  const last = changes[0].days[0].id!
  expect(changedFor(week([]), program.days[0])).toMatchObject({ done: false })
  // The round went on: nothing of it is done yet, and Home names its first day too.
  expect(changedFor(week([last]), program.days[0])).toBeNull()
  expect(changedFor(keptWeek({ ...program, done_day_ids: [1] }, held, new Set([last]), gear, today), program.days[0])).toMatchObject({ done: true })
})
