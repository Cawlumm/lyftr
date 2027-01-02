import { StyleSheet, Text } from 'react-native'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { router } from 'expo-router'
import { i18n, type ActiveSession, type OutboxEntry } from '@lyftr/shared'
import { finishedOf, useFinished } from '../../lib/finished'
import { weekOnPhone } from '../../lib/weekOnPhone'
import { haptic } from '../../lib/haptics'
import { client, useSettingsStore, useWorkoutOutbox, useWorkoutSession } from '../../lib/lyftr'
import { useWorkoutOutcome } from '../../lib/workoutOutcome'
import { LIFT_FRAMES } from '../ui/brand/liftFrames'
import * as jokes from '../mascot/jokes'
import { dropShare } from './FinishBar'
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
const set = (completed: boolean) => ({ set_number: 1, target_reps: 10, target_weight: 0, actual_reps: 10, actual_weight: 90, completed })
const session = (sets: boolean[], over: Partial<ActiveSession> = {}) => ({
  name: 'Starter plan', started_at: STARTED, tz_offset_minutes: -300, client_id: 'cid',
  plan: { day_name: 'Full body A', next_day_name: 'Full body B', next_day_number: 2 },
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
    expect(screen.getByText('Day 2: Full body B')).toBeTruthy()
    expect(screen.getByText('Wednesday')).toBeTruthy()
    expect(screen.getByText('Next time you do an exercise from today, you see what you lifted beside it.')).toBeTruthy()
    expect(screen.queryByTestId('finish-queued')).toBeNull()
    await fireEvent.press(screen.getByText('Done'))
    expect(router.dismissTo).toHaveBeenCalledWith('/')
  })

  it('writes a weekday that starts a line with a capital, where the language writes it small', async () => {
    await i18n.changeLanguage('es')
    await show(session([true, true, true]))
    expect(screen.getByText('Miércoles')).toBeTruthy()
  })

  it('does not call a few sets of a short one a whole workout', async () => {
    await show(session([true, false, false]), 0)
    expect(screen.getByText('You made a start')).toBeTruthy()
    expect(screen.getByText('1 of 3 sets done. That counts.')).toBeTruthy()
    expect(screen.getByLabelText('<1 minute')).toBeTruthy()
  })

  it('names the day for someone who knows what a split is', async () => {
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, experience: 'experienced' } }))
    await show(session([true]))
    expect(screen.getByText('Full body B')).toBeTruthy()
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, experience: 'new' } }))
  })

  it('the next day can be another one', async () => {
    await show(session([true]))
    await fireEvent.press(screen.getByRole('button', { name: 'Wednesday. Change the day' }))
    await act(async () => { jest.advanceTimersByTime(500) })
    await fireEvent.press(screen.getByRole('button', { name: 'Friday' }))
    // And back, so the choice does not outlive this test.
    await fireEvent.press(screen.getByRole('button', { name: 'Friday. Change the day' }))
    await act(async () => { jest.advanceTimersByTime(500) })
    await fireEvent.press(screen.getByRole('button', { name: 'Wednesday' }))
    expect(screen.getByRole('button', { name: 'Wednesday. Change the day' })).toBeTruthy()
  })

  it('what stands after a first workout comes one by one after Done, then Home', async () => {
    const step = (key: string) => ({ key, Page: ({ onDone }: { onDone: () => void }) => <Text onPress={onDone}>{key}</Text> })
    useFinished.getState().set(finished(session([true])))
    await render(<FinishScreen after={[step('one'), step('two')]} />)
    await fireEvent.press(screen.getByText('Done'))
    await fireEvent.press(screen.getByText('one'))
    expect(router.dismissTo).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByText('two'))
    expect(router.dismissTo).toHaveBeenCalledWith('/')
  })

  it('and not after a later one', async () => {
    useFinished.getState().set(finished(session([true]), { first: false, bests: 0 }))
    await render(<FinishScreen after={[{ key: 'x', Page: () => null }]} />)
    await fireEvent.press(screen.getByText('Done'))
    expect(router.dismissTo).toHaveBeenCalledWith('/')
  })

  describe('a page after the first workout that asks whether it is due', () => {
    const due = (key: string, answer: () => Promise<boolean>) => ({ key, due: answer, Page: ({ onDone }: { onDone: () => void }) => <Text onPress={onDone}>{key}</Text> })
    const open = async (after: Parameters<typeof FinishScreen>[0]['after'], first = true) => {
      useFinished.getState().set(finished(session([true]), { first }))
      await render(<FinishScreen after={after} />)
    }

    it('keeps its place in the order, and is left out by a no or a failure', async () => {
      await open([due('no', async () => false), due('one', async () => true), due('failed', async () => { throw new Error('offline') }), due('last', async () => true)])
      expect(screen.queryByText('one')).toBeNull()
      await fireEvent.press(screen.getByText('Done'))
      await fireEvent.press(screen.getByText('one'))
      expect(router.dismissTo).not.toHaveBeenCalled()
      await fireEvent.press(screen.getByText('last'))
      expect(router.dismissTo).toHaveBeenCalledWith('/')
    })

    it('is left out without an answer by Done, and a late yes puts nothing in front of anybody', async () => {
      let answer: (is: boolean) => void = () => {}
      await open([due('one', async () => true), due('late', () => new Promise((done) => { answer = done }))])
      await fireEvent.press(screen.getByText('Done'))
      await act(async () => answer(true))
      await fireEvent.press(screen.getByText('one'))
      expect(screen.queryByText('late')).toBeNull()
      expect(router.dismissTo).toHaveBeenCalledWith('/')
    })

    it('is not asked after a later workout', async () => {
      const ask = jest.fn(async () => true)
      await open([due('one', ask)], false)
      await fireEvent.press(screen.getByText('Done'))
      expect(ask).not.toHaveBeenCalled()
      expect(router.dismissTo).toHaveBeenCalledWith('/')
    })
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

  it('leads to the plan\'s review when there is something to review, over Home; a first workout has none', async () => {
    useFinished.getState().set(finished(session([true]), { first: false, progression: { program_id: 5, program_name: 'P', count: 3 } }))
    await render(<FinishScreen />)
    expect(screen.getByText('3 sets to check in your plan')).toBeTruthy()
    await fireEvent.press(screen.getByText("Use today's numbers next time"))
    expect(router.dismissTo).toHaveBeenCalledWith('/')
    expect(router.navigate).toHaveBeenCalledWith('/programs/5')
    await act(async () => { useFinished.setState((s) => ({ finish: { ...s.finish!, first: true } })) })
    expect(screen.queryByTestId('finish-review')).toBeNull()
  })

  it('has no such line when nothing was suggested, and shows it when a late upload brings one', async () => {
    useFinished.getState().set(finished(session([true]), { first: false }))
    await render(<FinishScreen />)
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

  it('the plate lands with one haptic, and the count goes up with it, not before', async () => {
    const landed = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    useFinished.getState().set(finished(session([true]), { first: false, trained: ['2026-12-14', '2026-12-16', '2026-12-18'] }))
    await render(<FinishScreen />)
    // For a screen reader the headline is there from the start and the old number never is.
    expect(screen.getByRole('heading', { name: 'As high as a step' })).toBeTruthy()
    expect(screen.queryByTestId('stack-count')).toBeNull()
    expect(screen.getByTestId('stack-count', { includeHiddenElements: true })).toHaveTextContent('3 training days')
    expect(landed).not.toHaveBeenCalled()
    await wait(3000)
    expect(landed).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('stack-count')).toHaveTextContent('4 training days')
  })

  it('with less movement stands finished from the first frame, and nothing lands or blinks', async () => {
    const landed = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, less_motion: true } }))
    useFinished.getState().set(finished(session([true]), { first: false, trained: ['2026-12-14', '2026-12-16', '2026-12-18'] }))
    await render(<FinishScreen />)
    expect(screen.getByTestId('stack-count')).toHaveTextContent('4 training days')
    await wait(3000)
    expect(landed).not.toHaveBeenCalled()
    useSettingsStore.setState(({ settings }) => ({ settings: { ...settings, less_motion: false } }))
  })

  describe('the bar', () => {
    const done = (n: number) => ({ exercise_id: n, exercise: { id: n, name: `E${n}` }, notes: '', sets: [true, true].map(set) })
    const three = { exercises: [done(1), done(2), done(3)] } as unknown as Partial<ActiveSession>
    const open = async () => {
      useFinished.getState().set(finished(session([], three), { first: false, trained: ['2026-12-14'], bestSets: new Set(['1:1']) }))
      await render(<FinishScreen />)
    }

    it('wears a colour an exercise, cream for the new best', async () => {
      await open()
      expect(useFinished.getState().finish!.plates.map((p) => [p.colour, p.apart])).toEqual([
        ['bright', false], ['bright', false], ['blue', true], ['cream', false], ['bright', true], ['bright', false],
      ])
      expect(screen.getByLabelText('Your bar: 6 sets')).toBeTruthy()
    })

    it('takes its plates after he has landed, a light haptic each; a tap puts the rest on at once', async () => {
      const light = jest.spyOn(haptic, 'tap').mockImplementation(() => {})
      jest.spyOn(haptic, 'commit').mockImplementation(() => {})
      light.mockClear()
      await open()
      await fireEvent.press(screen.getByTestId('finish-bar'))
      expect(light).not.toHaveBeenCalled()
      await wait(4500)
      expect(light).toHaveBeenCalledTimes(6)
      await fireEvent.press(screen.getByTestId('finish-bar'))
      expect(light).toHaveBeenCalledTimes(6)
    })

    it('a tap while they fall ends it', async () => {
      const light = jest.spyOn(haptic, 'tap').mockImplementation(() => {})
      jest.spyOn(haptic, 'commit').mockImplementation(() => {})
      await open()
      light.mockClear()
      for (let i = 0; i < 100 && light.mock.calls.length === 0; i++) await wait(50)
      const before = light.mock.calls.length
      expect(before).toBeLessThan(6)
      await fireEvent.press(screen.getByTestId('finish-bar'))
      await wait(2000)
      expect(light).toHaveBeenCalledTimes(before + 1)
    })

    it('lets each plate fall in its turn', () => {
      expect((dropShare as unknown as { __workletHash?: number }).__workletHash).toEqual(expect.any(Number))
      expect([dropShare(0, 0, 90, 170), dropShare(170, 0, 90, 170), dropShare(90, 1, 90, 170), dropShare(1e6, 5, 90, 170)]).toEqual([0, 1, 0, 1])
    })
  })

  it('a second workout on one day is done, with no plate', async () => {
    useFinished.getState().set(finished(session([true]), { first: false, trained: ['2026-12-21'] }))
    await render(<FinishScreen />)
    expect(screen.getByText('Full body A is done')).toBeTruthy()
    expect(screen.getByTestId('stack-count')).toHaveTextContent('1 training day')
  })

  // Without a history on the phone there is no stack to put a plate on.
  const unknown = async () => {
    useFinished.getState().set(finished(session([true]), { first: false }))
    await render(<FinishScreen />)
  }

  it('the bar lands, then he lifts it once his pictures are there, and again for a tap', async () => {
    const landed = jest.spyOn(haptic, 'tap').mockImplementation(() => {})
    const lockedOut = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    await unknown()
    await wait(400)
    expect(landed).toHaveBeenCalledTimes(1)
    await wait(1000)
    expect(lockedOut).not.toHaveBeenCalled()
    await arrive(...everyFrame)
    await wait(2500)
    expect(lockedOut).toHaveBeenCalledTimes(1)
    await fireEvent.press(screen.getByTestId('mascot-lift'))
    // The bar as it landed, the one plate of the session's own bar, and this tap.
    expect(landed).toHaveBeenCalledTimes(3)
    await wait(1000)
    expect(lockedOut).toHaveBeenCalledTimes(1)
  })

  it('does not lift while a picture is missing, and does when the last one comes, however late', async () => {
    jest.spyOn(haptic, 'tap').mockImplementation(() => {})
    const lockedOut = jest.spyOn(haptic, 'commit').mockImplementation(() => {})
    await unknown()
    await arrive(...everyFrame.slice(0, -1))
    await wait(10_000)
    expect(lockedOut).not.toHaveBeenCalled()
    await arrive(everyFrame.length - 1)
    await wait(2500)
    expect(lockedOut).toHaveBeenCalledTimes(1)
  })

  it('promises to show what was lifted only for working sets: a warm-up is not shown next time', async () => {
    const lifted = session([true, true])
    const sets = lifted.exercises[0].sets.map((x, i) => ({ ...x, is_warmup: i === 0, actual_weight: i === 0 ? 40 : 0, target_weight: 0 }))
    await show({ ...lifted, exercises: [{ ...lifted.exercises[0], sets }] })
    expect(screen.getByTestId('finish-next')).toBeTruthy()
    expect(screen.queryByText(/you see what you lifted/)).toBeNull()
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

  it('puts away the workout it is about, and no other', async () => {
    useWorkoutSession.setState({ session: session([true]) })
    await show(session([true]))
    expect(useWorkoutSession.getState().session).toBeNull()
    await act(async () => useFinished.getState().clear())
    useWorkoutSession.setState({ session: session([true], { client_id: 'next' }) })
    await show(session([true]))
    expect(useWorkoutSession.getState().session?.client_id).toBe('next')
    useWorkoutSession.setState({ session: null })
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

it('shows the week as a row where the screen is too short for the rack', async () => {
  const screenAt = jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 320, height: 568, scale: 2, fontScale: 1 })
  useFinished.getState().set(finished(session([true]), { first: false, bests: 0 }))
  await render(<FinishScreen />)
  expect(screen.getByTestId('week-row')).toBeTruthy()
  expect(screen.queryByTestId('home-rack')).toBeNull()
  screenAt.mockRestore()
})

// The joke after the cheer is the one place a mistake would be quiet: it must not follow a missed set.
describe('the joke after a finished workout', () => {
  it.each([['every set done', [true, true], 1], ['a set left out', [true, false], 0]] as const)('%s: %s', async (_, sets, told) => {
    const take = jest.spyOn(jokes, 'takeJoke')
    useFinished.getState().set(finished(session([...sets])))
    await render(<FinishScreen />)
    for (let i = 0; i < 12; i++) await act(async () => { jest.advanceTimersByTime(1000) })
    expect(take).toHaveBeenCalledTimes(told)
    take.mockRestore()
  })
})
