import { StyleSheet } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { i18n, type ActiveSession, type OutboxEntry } from '@lyftr/shared'
import { finishedOf, useFinished } from '../../lib/finished'
import { weekOnPhone } from '../../lib/weekOnPhone'
import { haptic } from '../../lib/haptics'
import { client, useSettingsStore, useWorkoutOutbox } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { LIFT_FRAMES } from '../ui/brand/liftFrames'
import { FinishScreen } from './FinishScreen'

jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native')
  return { router: { dismissTo: jest.fn(), navigate: jest.fn() }, Redirect: ({ href }: { href: string }) => <Text>{`redirect ${href}`}</Text> }
})
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: { children: unknown }) => children,
}))

// 23:30 on Monday 2026-12-21 in New York; the UTC instant is already Tuesday.
const STARTED = '2026-12-22T04:30:00.000Z'
const set = (completed: boolean) => ({ set_number: 1, target_reps: 10, target_weight: 0, actual_reps: 10, actual_weight: 0, completed })
const session = (sets: boolean[], over: Partial<ActiveSession> = {}) => ({
  name: 'Starter plan', started_at: STARTED, tz_offset_minutes: -300, client_id: 'cid',
  plan: { day_name: 'Full body A', next_day_name: 'Full body B' },
  exercises: [{ exercise_id: 1, exercise: { id: 1, name: 'Leg Press' }, notes: '', sets: sets.map(set) }],
  ...over,
}) as unknown as ActiveSession
const EMPTY_WEEK = Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-${21 + i}`, how: 'none' as const, groups: [] }))
const finished = (s: ActiveSession, over: Partial<Parameters<typeof finishedOf>[2]> = {}, minutes = 38) =>
  finishedOf(s, Date.parse(STARTED) + minutes * 60_000, { week: EMPTY_WEEK, first: true, bests: null, ...over })
const show = async (s: ActiveSession, minutes = 38) => {
  useFinished.getState().set(finished(s, {}, minutes))
  await render(<FinishScreen />)
}

beforeEach(async () => {
  jest.clearAllMocks()
  jest.useFakeTimers({ now: new Date('2026-12-21T17:00:00.000Z') })
  await i18n.changeLanguage('en')
  useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, days_per_week: 3 } }))
  useWorkoutOutbox.setState({ entries: [] })
})
afterEach(async () => { await act(async () => useFinished.getState().clear()); jest.useRealTimers() })

// The lift is stepped through 50 ms at a time, each a full render pass: about a hundred of them need
// more than 5 s on a busy CI runner.
jest.setTimeout(30_000)

describe('FinishScreen', () => {
  it('says what was done and what comes next, on the day the workout happened where it happened', async () => {
    await show(session([true, true, true]))
    expect(screen.getByText('First workout done!')).toBeTruthy()
    expect(screen.getByLabelText('1 exercise')).toBeTruthy()
    expect(screen.getByLabelText('3 sets')).toBeTruthy()
    expect(screen.getByLabelText('38 minutes')).toBeTruthy()
    expect(screen.getByText('Full body B')).toBeTruthy()
    expect(screen.getByText('Wednesday')).toBeTruthy()
    expect(screen.getByText('A rest day in between helps you recover.')).toBeTruthy()
    expect(screen.queryByTestId('finish-queued')).toBeNull()
    await fireEvent.press(screen.getByText('Done'))
    expect(router.dismissTo).toHaveBeenCalledWith('/')
  })

  it('does not call a few sets of a short one a whole workout', async () => {
    await show(session([true, false, false]), 0)
    expect(screen.getByText('You made a start')).toBeTruthy()
    expect(screen.getByText('1 of 3 sets done. That counts.')).toBeTruthy()
    expect(screen.getByLabelText('<1 minute')).toBeTruthy()
  })

  it('claims no rest day when the next one is tomorrow', async () => {
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, days_per_week: 5 } }))
    await show(session([true]))
    expect(screen.getByText('Tomorrow')).toBeTruthy()
    expect(screen.queryByText('A rest day in between helps you recover.')).toBeNull()
  })

  it('a workout that was not from a plan still says when to come back', async () => {
    await show(session([true], { plan: undefined }))
    expect(screen.getByText('Your next workout')).toBeTruthy()
  })

  it('says it is on the phone while the upload waits, and stops once it lands', async () => {
    useWorkoutOutbox.setState({ entries: [{ client_id: 'cid' } as OutboxEntry] })
    await show(session([true]))
    expect(screen.getByTestId('finish-queued')).toBeTruthy()
    await act(async () => useWorkoutOutbox.setState({ entries: [] }))
    expect(screen.queryByTestId('finish-queued')).toBeNull()
  })

  it('leads to the plan\'s review when there is something to review, over Home', async () => {
    useFinished.getState().set(finished(session([true]), { progression: { program_id: 5, program_name: 'P', count: 3 } }))
    await render(<FinishScreen />)
    expect(screen.getByText('3 sets to check in your plan')).toBeTruthy()
    await fireEvent.press(screen.getByText("Use today's numbers next time"))
    expect(router.dismissTo).toHaveBeenCalledWith('/')
    expect(router.navigate).toHaveBeenCalledWith('/programs/5')
  })

  it('has no such line when nothing was suggested, and shows it when a late upload brings one', async () => {
    await show(session([true]))
    expect(screen.queryByTestId('finish-review')).toBeNull()
    await act(async () => useWorkoutOutcome.getState().setOutcome({ kind: 'saved', workoutId: 1, clientId: 'cid', progression: { program_id: 5, program_name: 'P', count: 1 } }))
    expect(screen.getByText('1 set to check in your plan')).toBeTruthy()
    expect(useWorkoutOutcome.getState().outcome).toBeNull()
  })

  // In steps, because each part of the move starts from what the one before it rendered.
  const wait = async (ms: number) => { for (let t = 0; t < ms; t += 50) await act(async () => { jest.advanceTimersByTime(50) }) }
  const arrive = async (...frames: number[]) => {
    for (const i of frames) await fireEvent(screen.getByTestId(`lift-frame-${i}`, { includeHiddenElements: true }), 'load')
  }
  const everyFrame = LIFT_FRAMES.map((_, i) => i)

  it('the bar lands, then he lifts it once his pictures are there, and again for a tap', async () => {
    const landed = jest.spyOn(haptic, 'tap').mockImplementation(() => {})
    const lockedOut = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    await show(session([true]))
    await wait(400)
    expect(landed).toHaveBeenCalledTimes(1)
    await wait(1000)
    expect(lockedOut).not.toHaveBeenCalled()
    await arrive(...everyFrame)
    await wait(2500)
    expect(lockedOut).toHaveBeenCalledTimes(1)
    await fireEvent.press(screen.getByTestId('mascot-lift'))
    expect(landed).toHaveBeenCalledTimes(2)
    await wait(1000)
    expect(lockedOut).toHaveBeenCalledTimes(1)
  })

  it('does not lift while a picture is missing, and does when the last one comes, however late', async () => {
    jest.spyOn(haptic, 'tap').mockImplementation(() => {})
    const lockedOut = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    await show(session([true]))
    await arrive(...everyFrame.slice(0, -1))
    await wait(10_000)
    expect(lockedOut).not.toHaveBeenCalled()
    await arrive(everyFrame.length - 1)
    await wait(2500)
    expect(lockedOut).toHaveBeenCalledTimes(1)
  })

  describe('after a later workout', () => {
    const later = async (over: Partial<Parameters<typeof finishedOf>[2]>) => {
      useFinished.getState().set(finished(session([true, true]), { first: false, bests: 1, ...over }))
      await render(<FinishScreen />)
    }

    it('names the workout, says the next, and hangs today on the week, with no request', async () => {
      const ask = jest.spyOn(client.workoutAPI, 'summary')
      await later({})
      expect(screen.getByText('Full body A is done')).toBeTruthy()
      expect(screen.getByTestId('finish-next')).toHaveTextContent('Full body B is next, on Wednesday.')
      expect(screen.getByLabelText('1 new best')).toBeTruthy()
      expect(screen.getByLabelText('Today, trained, 2 sets')).toBeTruthy()
      expect(ask).not.toHaveBeenCalled()
    })

    it('takes the server\'s count of bests once it has the workout', async () => {
      jest.spyOn(client.workoutAPI, 'summary').mockResolvedValue({ bests: [{}, {}] } as never)
      await later({ workoutId: 9, bests: 0 })
      expect(screen.getByLabelText('2 new bests')).toBeTruthy()
    })

    it('keeps the phone\'s count when the server cannot say', async () => {
      jest.spyOn(client.workoutAPI, 'summary').mockRejectedValue(new Error('404'))
      await later({ workoutId: 9 })
      expect(screen.getByLabelText('1 new best')).toBeTruthy()
    })

    it('counts exercises instead when nothing can tell what was a best', async () => {
      await later({ bests: null })
      expect(screen.getByLabelText('1 exercise')).toBeTruthy()
      expect(screen.queryByLabelText(/new best/)).toBeNull()
    })

    it('says it waits on the phone in place of the next one', async () => {
      useWorkoutOutbox.setState({ entries: [{ client_id: 'cid' } as OutboxEntry] })
      await later({})
      expect(screen.getByTestId('finish-queued')).toHaveTextContent('Saved on this phone. It uploads when there is signal.')
      expect(screen.queryByTestId('finish-next')).toBeNull()
    })
  })

  it('holds the week only for its own account and week', async () => {
    const owner = { user_id: 1, server_url: 'https://one.example' }
    await mockAsyncStorage.setItem('lyftr_week', JSON.stringify({ owner, days: EMPTY_WEEK.map((d) => ({ ...d, how: 'later', groups: [3] })) }))
    expect((await weekOnPhone(owner, '2026-12-23'))[0].groups).toEqual([3])
    expect((await weekOnPhone({ ...owner, user_id: 2 }, '2026-12-23'))[0].groups).toEqual([])
    expect((await weekOnPhone(owner, '2026-12-29'))[0]).toMatchObject({ day: '2026-12-28', groups: [] })
  })

  it('goes Home when opened by its address', async () => {
    await render(<FinishScreen />)
    expect(screen.getByText('redirect /')).toBeTruthy()
  })
})

// The phone may hold no week, right after signing in: the server's and the queue's plates join it.
it("takes the week's other workouts, earlier days and the same day, once they are read", async () => {
  const lifted = (started_at: string, n: number) => ({ id: n, name: 'W', started_at, tz_offset_minutes: -300, exercises: [{ sets: Array.from({ length: n }, () => ({})) }] })
  jest.spyOn(client.workoutAPI, 'list').mockResolvedValue([lifted(STARTED, 1), lifted('2026-12-21T15:00:00.000Z', 4), lifted('2026-12-22T15:00:00.000Z', 2)] as never)
  jest.setSystemTime(new Date('2026-12-22T17:00:00.000Z'))
  await show(session([true]), 38)
  await act(async () => { useFinished.setState((s) => ({ finish: { ...s.finish!, first: false, bests: 0 } })) })
  await act(async () => {})
  // The page stands on the day trained: the earlier workout of that day lies under this one, and the
  // next day's is on its own peg.
  expect(screen.getByLabelText('Today, trained, 5 sets')).toBeTruthy()
  expect(screen.getByLabelText('Tuesday, trained, 2 sets')).toBeTruthy()
})

it('says long minutes with their thousands mark', async () => {
  await show(session([true]), 1150)
  expect(screen.getByLabelText('1,150 minutes')).toBeTruthy()
})

// What stands under the fold is cut at the rack's shelf.
it('takes height off the rack until the page fits above Done', async () => {
  useFinished.getState().set(finished(session([true]), { first: false, bests: 0 }))
  await render(<FinishScreen />)
  const height = () => StyleSheet.flatten(screen.getByTestId('home-rack').props.style).height
  const full = height()
  const scroll = screen.getByTestId('finish-scroll')
  await fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: 700, width: 390 } } })
  await fireEvent(scroll, 'contentSizeChange', 390, 740)
  expect(height()).toBe(full - 40)
  // It fits now, and stays as it is.
  await fireEvent(scroll, 'contentSizeChange', 390, 700)
  expect(height()).toBe(full - 40)
})
