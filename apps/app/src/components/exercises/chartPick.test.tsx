import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
// What the chart hands the web's pointer and key layer (ChartTooltip.web, held by chartPick.web.test).
const mockLayer = jest.fn()
jest.mock('../ui/ChartTooltip', () => ({ ChartTooltip: (props: unknown) => { mockLayer(props); return null } }))

import { ExerciseHistoryChart } from '../workouts/ExerciseHistoryChart'

const data = [{ date: 'Oct 1', weight: 100 }, { date: 'Nov 1', weight: 110 }, { date: 'Dec 1', weight: 120 }]

describe('picking a point of the line', () => {
  it('by finger', async () => {
    const onPick = jest.fn()
    await render(<ExerciseHistoryChart data={data} width={300} unit="lb" plain hideBubble onPick={onPick} />)
    await fireEvent.press(screen.getByTestId('chart-point-1'))
    expect(onPick).toHaveBeenCalledWith(1)
  })

  it('hands every point, and the pick, to the pointer and key layer', async () => {
    const onPick = jest.fn()
    await render(<ExerciseHistoryChart data={data} width={300} unit="lb" label="How it moved" plain onPick={onPick} />)
    const props = mockLayer.mock.calls.at(-1)[0]
    expect(props.label).toBe('How it moved')
    expect(props.points).toHaveLength(3)
    expect(props.points[0].x).toBeLessThan(props.points[2].x)
    expect(props.onPick).toBe(onPick)
    expect(props.describe(1)[1]).toBe('Nov 1')
  })
})
