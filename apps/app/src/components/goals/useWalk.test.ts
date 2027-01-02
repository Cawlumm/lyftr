// A walk plays once: the record is written as it starts, per goal, and a covered screen waits.
import { renderHook } from '@testing-library/react-native'
import type { Goal } from '@lyftr/shared/src/pro/goals/plans'

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'))
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }))

import { useGoalStore } from './store'
import { useWalk } from './useWalk'
import type { Pictures } from './climbArt'

const look = (goal: Goal, step: number, fill = 0) => renderHook((p: { goal: Goal; step: number; fill: number }) => useWalk(p.goal, p.step, p.fill), { initialProps: { goal, step, fill } })
const walked = () => useGoalStore.getState().walked

beforeEach(() => { useGoalStore.setState({ walked: {} }) })

it('plays nothing the first time it has no record, and writes one', async () => {
  const { result } = await look('pushups', 4, 0.5)
  expect(result.current.play).toBeNull()
  expect(walked().pushups).toEqual({ step: 4, fill: 0.5 })
})

it('plays a step once: opened again, it stands there', async () => {
  useGoalStore.setState({ walked: { pushups: { step: 2, fill: 0.8 } } })
  const first = await look('pushups', 3)
  expect(first.result.current.play?.walk).toEqual({ kind: 'walk', from: 2, fill: 0.8 })
  expect(walked().pushups).toEqual({ step: 3, fill: 0 })
  await first.unmount()
  expect((await look('pushups', 3)).result.current.play).toBeNull()
})

it('keeps a walk under way when the fill moves on', async () => {
  useGoalStore.setState({ walked: { pushups: { step: 0, fill: 0 } } })
  const page = await look('pushups', 4)
  const playing = page.result.current.play
  await page.rerender({ goal: 'pushups', step: 4, fill: 0.3 })
  expect(page.result.current.play).toBe(playing)
})

it('holds each goal to its own record', async () => {
  useGoalStore.setState({ walked: { pushups: { step: 5, fill: 0 } } })
  const page = await look('pushups', 5)
  await page.rerender({ goal: 'pullup', step: 3, fill: 0 })
  expect(page.result.current.play).toBeNull()
  expect(walked()).toEqual({ pushups: { step: 5, fill: 0 }, pullup: { step: 3, fill: 0 } })
})

it('keeps a walk for the next opening when its pictures are late', async () => {
  useGoalStore.setState({ walked: { pushups: { step: 2, fill: 0 } } })
  const page = await renderHook((pictures: Pictures) => useWalk('pushups', 4, 0, pictures), { initialProps: 'loading' as Pictures })
  expect(walked().pushups).toEqual({ step: 2, fill: 0 })
  await page.rerender('late')
  expect(page.result.current.play).toBeNull()
  expect(walked().pushups).toEqual({ step: 2, fill: 0 })
  await page.unmount()
  expect((await look('pushups', 4)).result.current.play?.walk).toEqual({ kind: 'walk', from: 2, fill: 0 })
})
