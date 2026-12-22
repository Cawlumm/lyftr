import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, TRACKING_TYPES, type TrackingType } from '@lyftr/shared'
import { SetFields, setFieldColumns, type SetField, type SetFieldValues } from './SetFields'
import { useSettingsStore } from '../../lib/lyftr'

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

beforeEach(async () => {
  await i18n.changeLanguage('en')
  // Loaded, so the unit is the account's own and the fields take numbers.
  useSettingsStore.setState({ loaded: true, loadFailed: false })
})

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

  // Gym Mode corrects a live set: a tap lands where it was aimed rather than selecting the
  // value, so a second digit does not replace the first (#151). The row form keeps select-all.
  it('SetFields tiles do not select reps or weight on focus (#151)', async () => {
    await setup('weight_reps', 'tiles')
    expect(screen.getByLabelText('Reps').props.selectTextOnFocus).toBe(false)
    expect(screen.getByLabelText('Weight').props.selectTextOnFocus).toBe(false)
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

  // en-US: a colon and ASCII digits are typed the same on every locale's keyboard, so the result is locale-independent.
  it('SetFields time field: a typed colon reads as m:ss, and 99:99 keeps the last valid value', async () => {
    const Harness = () => {
      const [v, setV] = useState<SetFieldValues>({})
      return <SetFields type="time" variant="row" unit="kg" value={v} labels={LABELS} onChange={(_f, n) => setV({ duration: n })} />
    }
    await render(<Harness />)
    const field = () => screen.getByLabelText('T')
    for (const typed of ['9', '9:', '99:', '99:9']) await fireEvent.changeText(field(), typed === '9' ? '9' : typed === '9:' ? '0:09:' : typed)
    expect(field().props.value).toBe('99:9')
    await fireEvent.changeText(field(), '99:99')
    expect(field().props.value).toBe('99:9')
    await fireEvent.changeText(field(), '99:09')
    expect(field().props.value).toBe('99:09')
  })

  it('SetFields time field: leaving 100:00 shows the stored 1:40:00', async () => {
    const Harness = () => {
      const [v, setV] = useState<SetFieldValues>({})
      return <SetFields type="time" variant="row" unit="kg" value={v} labels={LABELS} onChange={(_f, n) => setV({ duration: n })} />
    }
    await render(<Harness />)
    for (const typed of ['1', '1:', '1:0', '100:', '100:0', '100:00']) await fireEvent.changeText(screen.getByLabelText('T'), typed === '1' ? '1' : typed === '1:' ? '0:01:' : typed === '1:0' ? '1:0' : typed)
    expect(screen.getByLabelText('T').props.value).toBe('100:00')
    await fireEvent(screen.getByLabelText('T'), 'blur')
    expect(screen.getByLabelText('T').props.value).toBe('1:40:00')
  })

  it('SetFields time field says what format it takes: placeholder and hint', async () => {
    await setup('time', 'row')
    expect(screen.getByLabelText('T').props.placeholder).toBe('0:00')
    expect(screen.getByLabelText('T').props.accessibilityHint).toMatch(/130 = 1:30/)
  })

  it('SetFields time tile shows the format caption', async () => {
    await setup('time', 'tiles')
    expect(screen.getByText('130 = 1:30')).toBeTruthy()
    expect(screen.getByLabelText('Time').props.accessibilityHint).toMatch(/130 = 1:30/)
  })

  it('SetFields time tile: the steppers are disabled while the stopwatch runs, and say so', async () => {
    const view = await render(<SetFields type="time" variant="tiles" unit="kg" value={{}} onChange={jest.fn()} />)
    expect(screen.getByLabelText('Increase time').props.accessibilityState).toMatchObject({ disabled: false })
    await view.rerender(<SetFields type="time" variant="tiles" unit="kg" value={{ duration: 30 }} runningSince={Date.now()} onChange={jest.fn()} />)
    expect(screen.getByLabelText('Increase time').props.accessibilityState).toMatchObject({ disabled: true })
    expect(screen.getByLabelText('Decrease time').props.accessibilityState).toMatchObject({ disabled: true })
  })

  it('SetFields running clock resumes from the time already on the set', async () => {
    jest.useFakeTimers()
    await render(<SetFields type="time" variant="tiles" unit="kg" value={{ duration: 30 }} runningSince={Date.now()} onChange={jest.fn()} />)
    expect(screen.getByTestId('gym-running-clock').props.children).toBe('0:30')
    jest.useRealTimers()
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

  it('SetFields tiles step a cardio time by 15 s and distance by 0.1', async () => {
    const t = await setup('distance_time', 'tiles', { distance: 1000, duration: 60 })
    await fireEvent.press(screen.getByLabelText('Increase time'))
    expect(t.onChange).toHaveBeenCalledWith('duration', 75)
    await fireEvent.press(screen.getByLabelText('Increase distance'))
    expect(t.onChange).toHaveBeenCalledWith('distance', 1100)
  })

  it('SetFields tiles step a hold by 5 s, and a weight by what the equipment loads', async () => {
    const hold = await setup('time', 'tiles', { duration: 60 })
    await fireEvent.press(screen.getByLabelText('Increase time'))
    expect(hold.onChange).toHaveBeenCalledWith('duration', 65)
    await hold.view.unmount()
    for (const [equipment, unit, next] of [['barbell', 'lb', 105], ['barbell', 'kg', 102.5], ['cable', 'lb', 102.5]] as const) {
      const onChange = jest.fn()
      const view = await render(<SetFields type="weight_reps" variant="tiles" unit={unit} equipment={equipment} value={{ weight: 100 }} onChange={onChange} />)
      await fireEvent.press(screen.getByLabelText('Increase weight'))
      expect(onChange).toHaveBeenCalledWith('weight', next)
      await view.unmount()
    }
  })
})
