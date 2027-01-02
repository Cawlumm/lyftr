import { useState } from 'react'
import { Platform } from 'react-native'
import { fireEvent, render, screen } from '@testing-library/react-native'
import mockAsyncStorage from '@react-native-async-storage/async-storage/jest/async-storage-mock'
import { i18n, TRACKING_TYPES, type TrackingType } from '@lyftr/shared'
import { SetFields, setFieldColumns, type SetField, type SetFieldValues } from './SetFields'
import { useSettingsStore } from '../../lib/lyftr'
import { PadContext } from '../ui/Pad'
import { createPad } from '../ui/padState'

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

const setup = async (type: TrackingType, value: SetFieldValues = {}, unit = 'kg') => {
  const onChange = jest.fn()
  const view = await render(<SetFields type={type} unit={unit} value={value} onChange={onChange} labels={LABELS} />)
  return { onChange, view }
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  // Loaded, so the unit is the account's own and the fields take numbers.
  useSettingsStore.setState({ loaded: true, loadFailed: false })
})

describe('a real field for a weight', () => {
  const onPad = async (value: SetFieldValues) => {
    jest.replaceProperty(Platform, 'OS', 'web')
    window.matchMedia = (() => ({ matches: true })) as never
    const pad = createPad({ get: () => ({ rule: { mode: 'decimal', max: 907.2 }, value: '', set: () => {}, name: 'weight' }), next: () => null })
    const onChange = jest.fn()
    await render(<PadContext.Provider value={pad as never}><SetFields type="weight_reps" look="plate" padRow="0:0" unit="kg" value={value} onChange={onChange} labels={LABELS} /></PadContext.Provider>)
    await fireEvent(screen.getByLabelText('W'), 'focus')
    return onChange
  }
  afterEach(() => jest.restoreAllMocks())

  it('takes nothing over the limit and says what the most is', async () => {
    const onChange = await onPad({ weight: 70 })
    await fireEvent.changeText(screen.getByLabelText('W'), '5070')
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByLabelText('W').props.value).toBe('70')
    expect(screen.getByText('max 907.2 kg')).toBeTruthy()
    await fireEvent.changeText(screen.getByLabelText('W'), '50')
    expect(onChange).toHaveBeenCalledWith('weight', 50)
    expect(screen.queryByText('max 907.2 kg')).toBeNull()
  })

  it('selects its number again on a tap while it has the focus', async () => {
    await onPad({ weight: 70 })
    const select = jest.fn()
    screen.getByLabelText('W').props.onClick({ currentTarget: { select } })
    expect(select).toHaveBeenCalled()
  })
})

describe('SetFields', () => {
  it('SetFields renders exactly the inputs of each type', async () => {
    for (const type of TRACKING_TYPES) {
      const { view } = await setup(type)
      const shown = (Object.keys(LABELS) as SetField[]).filter((f) => screen.queryByLabelText(LABELS[f]))
      expect(shown.sort()).toEqual([...EXPECTED[type]].sort())
      expect(setFieldColumns(type)).toEqual(EXPECTED[type])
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
      return <SetFields type="time" unit="kg" value={v} labels={LABELS} onChange={(_f, n) => setV({ duration: n })} />
    }
    await render(<Harness />)
    await fireEvent.changeText(screen.getByLabelText('T'), '130')
    expect(screen.getByLabelText('T').props.value).toBe('1:30')
    await fireEvent.changeText(screen.getByLabelText('T'), 'a1:30x0')
    expect(screen.getByLabelText('T').props.value).toBe('13:00')
  })

  it('SetFields time field reports seconds and shows an hour as h:mm:ss', async () => {
    const { onChange } = await setup('time', { duration: 3725 })
    expect(screen.getByLabelText('T').props.value).toBe('1:02:05')
    await fireEvent.changeText(screen.getByLabelText('T'), '10000')
    expect(onChange).toHaveBeenCalledWith('duration', 3600)
  })

  // en-US: a colon and ASCII digits are typed the same on every locale's keyboard, so the result is locale-independent.
  it('SetFields time field: a typed colon reads as m:ss, and 99:99 keeps the last valid value', async () => {
    const Harness = () => {
      const [v, setV] = useState<SetFieldValues>({})
      return <SetFields type="time" unit="kg" value={v} labels={LABELS} onChange={(_f, n) => setV({ duration: n })} />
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
      return <SetFields type="time" unit="kg" value={v} labels={LABELS} onChange={(_f, n) => setV({ duration: n })} />
    }
    await render(<Harness />)
    for (const typed of ['1', '1:', '1:0', '100:', '100:0', '100:00']) await fireEvent.changeText(screen.getByLabelText('T'), typed === '1' ? '1' : typed === '1:' ? '0:01:' : typed === '1:0' ? '1:0' : typed)
    expect(screen.getByLabelText('T').props.value).toBe('100:00')
    await fireEvent(screen.getByLabelText('T'), 'blur')
    expect(screen.getByLabelText('T').props.value).toBe('1:40:00')
  })

  it('SetFields time field says what format it takes: placeholder and hint', async () => {
    await setup('time')
    expect(screen.getByLabelText('T').props.placeholder).toBe('0:00')
    expect(screen.getByLabelText('T').props.accessibilityHint).toMatch(/130 = 1:30/)
  })

  it('SetFields distance converts by weight unit', async () => {
    const km = await setup('distance_time', { distance: 5200 }, 'kg')
    expect(screen.getByLabelText('D').props.value).toBe('5.2')
    await fireEvent.changeText(screen.getByLabelText('D'), '10')
    expect(km.onChange).toHaveBeenCalledWith('distance', 10000)
    await km.view.unmount()

    const mi = await setup('distance_time', { distance: 1609.344 }, 'lb')
    expect(screen.getByLabelText('D').props.value).toBe('1')
    await fireEvent.changeText(screen.getByLabelText('D'), '3,1')
    const [, meters] = mi.onChange.mock.calls[0].slice(0)
    expect(meters).toBeCloseTo(4988.97, 1)
  })

  it('SetFields caps typed distance to two decimals and shows a stored one tidy', async () => {
    const km = await setup('distance_time', {}, 'kg')
    await fireEvent.changeText(screen.getByLabelText('D'), '3.145')
    expect(km.onChange).toHaveBeenLastCalledWith('distance', 3140)
    await fireEvent.changeText(screen.getByLabelText('D'), '3,145')
    expect(km.onChange).toHaveBeenLastCalledWith('distance', 3140)
    await km.view.unmount()
    const shown = await setup('distance_time', { distance: 3145 }, 'kg')
    expect(screen.getByLabelText('D').props.value).toBe('3.15')
    await shown.view.unmount()
    await setup('distance_time', { distance: 5200 }, 'lb')
    expect(screen.getByLabelText('D').props.value).toBe('3.23')
  })

  it('SetFields: typing a two-decimal distance is not rewritten while the store echoes it back', async () => {
    const Harness = () => {
      const [v, setV] = useState<SetFieldValues>({})
      return <SetFields type="distance_time" unit="kg" value={v} onChange={(f, n) => setV((p) => ({ ...p, [f]: n }))} labels={LABELS} />
    }
    await render(<Harness />)
    for (const typed of ['3', '3.1', '3.14', '3.145']) await fireEvent.changeText(screen.getByLabelText('D'), typed)
    expect(screen.getByLabelText('D').props.value).toBe('3.14')
    await fireEvent.changeText(screen.getByLabelText('D'), '0.05')
    expect(screen.getByLabelText('D').props.value).toBe('0.05')
  })

  it('SetFields sanitises typed numbers (comma decimal, letters) and caps weight to one decimal', async () => {
    const { onChange } = await setup('weight_reps')
    await fireEvent.changeText(screen.getByLabelText('W'), '12,5kg')
    expect(onChange).toHaveBeenLastCalledWith('weight', 12.5)
    await fireEvent.changeText(screen.getByLabelText('W'), '12.34567')
    expect(onChange).toHaveBeenLastCalledWith('weight', 12.3)
    expect(screen.getByLabelText('W').props.value).toBe('12.3')
    await fireEvent.changeText(screen.getByLabelText('W'), '12,34567')
    expect(onChange).toHaveBeenLastCalledWith('weight', 12.3)
    expect(screen.getByLabelText('W').props.value).toBe('12.3')
    await fireEvent.changeText(screen.getByLabelText('W'), '1.234,5')
    expect(onChange).toHaveBeenLastCalledWith('weight', 1.2)
    expect(screen.getByLabelText('W').props.value).toBe('1.2')
    await fireEvent.changeText(screen.getByLabelText('R'), '8.5')
    expect(onChange).toHaveBeenLastCalledWith('reps', 85)
  })
})

// A named text size brings a line height, and iOS draws an input's text low in it.
it.each(['plate', undefined] as const)('gives its inputs no line height (look: %s)', async (look) => {
  await render(<SetFields type="weight_reps" unit="lbs" value={{ weight: 100, reps: 5 }} onChange={() => {}} labels={LABELS} look={look} />)
  for (const name of [LABELS.weight, LABELS.reps]) {
    expect(screen.getByLabelText(name).props.className).toContain('text-tx-primary')
    expect(screen.getByLabelText(name).props.className).not.toMatch(/(^| )text-(xs|sm|base|lg|xl|[2-9]xl)( |$)/)
  }
})
