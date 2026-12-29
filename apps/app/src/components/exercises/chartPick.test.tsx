import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
// What the chart hands the web's pointer and key layer (ChartTooltip.web, held by chartPick.web.test).
const mockLayer = jest.fn()
jest.mock('../ui/ChartTooltip', () => ({ ChartTooltip: (props: unknown) => { mockLayer(props); return null } }))

import { SessionLine, type Session } from '../workouts/history/SessionLine'

const session = (date: string, value: number, best = false): Session => ({ date, value, best, said: `${date}, ${value} lb` })
const data = [session('Oct 1', 100), session('Nov 1', 110, true), session('Dec 1', 120)]
const onShow = jest.fn()
const onKeep = jest.fn()
const line = (over: Partial<Parameters<typeof SessionLine>[0]> = {}) =>
  <SessionLine data={data} width={300} height={160} label="How it moved" format={(v) => `${v} lb`} over={null} kept={null} onShow={onShow} onKeep={onKeep} {...over} />

beforeEach(() => { onShow.mockReset(); onKeep.mockReset(); mockLayer.mockReset() })

describe('picking a session of the line', () => {
  it('by a tap, and by a second one lets it go', async () => {
    const view = await render(line())
    await fireEvent.press(screen.getByTestId('chart-point-1', { includeHiddenElements: true }))
    expect(onKeep).toHaveBeenLastCalledWith(1)
    await view.rerender(line({ kept: 1 }))
    await fireEvent.press(screen.getByTestId('chart-point-1', { includeHiddenElements: true }))
    expect(onKeep).toHaveBeenLastCalledWith(null)
  })

  // What the responder system hands a pan: where the one finger began and is.
  const touch = (x: number, from = 20) => ({
    nativeEvent: { touches: [{}], pageX: x, pageY: 10, timestamp: x },
    touchHistory: {
      numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: x,
      touchBank: [{ touchActive: true, startPageX: from, startPageY: 10, startTimeStamp: 0, currentPageX: x, currentPageY: 10, currentTimeStamp: x, previousPageX: from, previousPageY: 10, previousTimeStamp: 0 }],
    },
  })

  it('by a finger along it: once for each session it passes, and the last one stays', async () => {
    await render(line())
    const on = screen.getByTestId('session-line').props
    on.onStartShouldSetResponderCapture(touch(20))
    expect(on.onMoveShouldSetResponderCapture(touch(24))).toBe(false)
    expect(on.onMoveShouldSetResponderCapture(touch(60))).toBe(true)
    on.onResponderGrant(touch(60))
    for (const x of [70, 140, 150, 160, 280]) on.onResponderMove(touch(x))
    expect(onShow.mock.calls.map(([i]) => i)).toEqual([0, 1, 2])
    expect(on.onResponderTerminationRequest(touch(280))).toBe(false)
    on.onResponderRelease(touch(280))
    expect(onKeep).toHaveBeenLastCalledWith(2)
  })

  it('steps for a screen reader, which hears the whole session', async () => {
    await render(line({ kept: 1 }))
    const slider = screen.getByLabelText('How it moved')
    expect(slider.props).toMatchObject({ accessibilityRole: 'adjustable', accessibilityValue: { text: 'Nov 1, 110 lb' } })
    slider.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } })
    expect(onKeep).toHaveBeenLastCalledWith(2)
    slider.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } })
    expect(onKeep).toHaveBeenLastCalledWith(0)
  })

  it('has a mark for each best, and the first and the last value written at it', async () => {
    await render(line())
    expect(screen.getAllByTestId('session-best', { includeHiddenElements: true })).toHaveLength(1)
    const written = JSON.stringify(screen.toJSON())
    expect(written).toContain('100 lb')
    expect(written).toContain('120 lb')
    expect(written).not.toContain('110 lb"')
  })

  it('hands every session, and the pick, to the pointer and key layer', async () => {
    await render(line())
    const props = mockLayer.mock.calls.at(-1)[0]
    expect(props.label).toBe('How it moved')
    expect(props.points).toHaveLength(3)
    expect(props.points[0].x).toBeLessThan(props.points[2].x)
    props.onPick(2)
    expect(onKeep).toHaveBeenLastCalledWith(2)
    expect(props.describe(1)).toEqual(['Nov 1, 110 lb'])
  })
})
