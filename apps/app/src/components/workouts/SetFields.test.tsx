import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, TRACKING_TYPES, type TrackingType } from '@lyftr/shared'
import { SetFields, setFieldColumns, type SetField, type SetFieldValues } from './SetFields'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('@react-native-async-storage/async-storage', () => mockAsyncStorage)

const LABELS = { weight: 'W', reps: 'R', distance: 'D', duration: 'T' }
const EXPECTED: Record<TrackingType, SetField[]> = {
  weight_reps: ['reps', 'weight'],
  reps: ['reps'],
  time: ['duration'],
  distance_time: ['distance', 'duration'],
  time_weight: ['weight', 'duration'],
}

const setup = async (type: TrackingType, variant: 'row' | 'tiles', value: SetFieldValues = {}, unit = 'kg') => {
  const onChange = jest.fn()
  const view = await render(<SetFields type={type} variant={variant} unit={unit} value={value} onChange={onChange} labels={LABELS} />)
  return { onChange, view }
}

beforeEach(async () => { await i18n.changeLanguage('en') })

describe('SetFields', () => {
  it('SetFields renders exactly the inputs of each type (row)', async () => {
    for (const type of TRACKING_TYPES) {
      const { view } = await setup(type, 'row')
      const shown = (Object.keys(LABELS) as SetField[]).filter((f) => screen.queryByLabelText(LABELS[f]))
      expect(shown.sort()).toEqual([...EXPECTED[type]].sort())
      expect(setFieldColumns(type)).toEqual(EXPECTED[type])
      await view.unmount()
    }
  })

  it('SetFields renders exactly the inputs of each type (tiles)', async () => {
    const labels: Record<SetField, string> = { weight: 'Weight', reps: 'Reps', distance: 'Distance', duration: 'Time' }
    for (const type of TRACKING_TYPES) {
      const { view } = await setup(type, 'tiles')
      const shown = (Object.keys(labels) as SetField[]).filter((f) => screen.queryByLabelText(labels[f]))
      expect(shown.sort()).toEqual([...EXPECTED[type]].sort())
      await view.unmount()
    }
  })

  it('SetFields renders the reps, weight, distance, time order', async () => {
    expect(setFieldColumns('weight_reps')).toEqual(['reps', 'weight'])
    expect(setFieldColumns('distance_time')).toEqual(['distance', 'duration'])
  })

  it('SetFields time field reads 130 as 1:30', async () => {
    const Harness = () => {
      const [v, setV] = useState<SetFieldValues>({})
      return <SetFields type="time" variant="row" unit="kg" value={v} labels={LABELS} onChange={(_f, n) => setV({ duration: n })} />
    }
    await render(<Harness />)
    await fireEvent.changeText(screen.getByLabelText('T'), '130')
    expect(screen.getByLabelText('T').props.value).toBe('1:30')
    await fireEvent.changeText(screen.getByLabelText('T'), 'a1:30x0')
    expect(screen.getByLabelText('T').props.value).toBe('13:00')
  })

  it('SetFields time field reports seconds and shows an hour as h:mm:ss', async () => {
    const { onChange } = await setup('time', 'row', { duration: 3725 })
    expect(screen.getByLabelText('T').props.value).toBe('1:02:05')
    await fireEvent.changeText(screen.getByLabelText('T'), '10000')
    expect(onChange).toHaveBeenCalledWith('duration', 3600)
  })

  it('SetFields distance converts by weight unit', async () => {
    const km = await setup('distance_time', 'row', { distance: 5200 }, 'kg')
    expect(screen.getByLabelText('D').props.value).toBe('5.2')
    await fireEvent.changeText(screen.getByLabelText('D'), '10')
    expect(km.onChange).toHaveBeenCalledWith('distance', 10000)
    await km.view.unmount()

    const mi = await setup('distance_time', 'row', { distance: 1609.344 }, 'lb')
    expect(screen.getByLabelText('D').props.value).toBe('1')
    await fireEvent.changeText(screen.getByLabelText('D'), '3,1')
    const [, meters] = mi.onChange.mock.calls[0].slice(0)
    expect(meters).toBeCloseTo(4988.97, 1)
  })

  it('SetFields keeps exactly what is typed in a distance field, and shows a stored one tidy', async () => {
    const km = await setup('distance_time', 'row', {}, 'kg')
    await fireEvent.changeText(screen.getByLabelText('D'), '3.145')
    expect(km.onChange).toHaveBeenCalledWith('distance', 3145)
    await km.view.unmount()
    const shown = await setup('distance_time', 'row', { distance: 3145 }, 'kg')
    expect(screen.getByLabelText('D').props.value).toBe('3.15')
    await shown.view.unmount()
    await setup('distance_time', 'row', { distance: 5200 }, 'lb')
    expect(screen.getByLabelText('D').props.value).toBe('3.23')
  })

  it('SetFields: typing 3.145 is not rewritten while the store echoes it back', async () => {
    const Harness = () => {
      const [v, setV] = useState<SetFieldValues>({})
      return <SetFields type="distance_time" variant="row" unit="kg" value={v} onChange={(f, n) => setV((p) => ({ ...p, [f]: n }))} labels={LABELS} />
    }
    await render(<Harness />)
    for (const typed of ['3', '3.1', '3.14', '3.145']) await fireEvent.changeText(screen.getByLabelText('D'), typed)
    expect(screen.getByLabelText('D').props.value).toBe('3.145')
    await fireEvent.changeText(screen.getByLabelText('D'), '0.005')
    expect(screen.getByLabelText('D').props.value).toBe('0.005')
  })

  it('SetFields sanitises typed numbers (comma decimal, letters)', async () => {
    const { onChange } = await setup('weight_reps', 'row')
    await fireEvent.changeText(screen.getByLabelText('W'), '12,5kg')
    expect(onChange).toHaveBeenCalledWith('weight', 12.5)
    await fireEvent.changeText(screen.getByLabelText('R'), '8.5')
    expect(onChange).toHaveBeenCalledWith('reps', 85)
  })

  it('SetFields tiles step time by 5 s and distance by 0.1', async () => {
    const t = await setup('distance_time', 'tiles', { distance: 1000, duration: 60 })
    await fireEvent.press(screen.getByLabelText('Increase time'))
    expect(t.onChange).toHaveBeenCalledWith('duration', 65)
    await fireEvent.press(screen.getByLabelText('Increase distance'))
    expect(t.onChange).toHaveBeenCalledWith('distance', 1100)
  })
})
