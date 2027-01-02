import { render } from '@testing-library/react-native'
import { Platform } from 'react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { bodyParts } from '../figures/bodyMuscles'
import { BodyHeatMap, workedMost } from './BodyHeatMap'

describe('workedMost', () => {
  const of = (list: [string, number][]) => workedMost(list.map(([muscle, sets]) => ({ muscle, sets })), bodyParts)
  it('puts each muscle in one of four steps against the busiest one', () => {
    expect(of([['chest', 40], ['lats', 30], ['biceps', 20], ['neck', 1], ['calves', 0]]).step).toEqual({ chest: 3, lats: 2, biceps: 1, neck: 0 })
  })
  it('keeps lats and middle back apart, and adds up what lands on one part', () => {
    expect(of([['lats', 40], ['middle-back', 10], ['core', 10], ['obliques', 10], ['abdominals', 10]]).step).toEqual({ lats: 3, 'middle-back': 0, abdominals: 2 })
  })
  it('is empty with no sets', () => {
    expect(of([]).main).toEqual([])
    expect(of([['chest', 0]]).main).toEqual([])
  })
})

describe('BodyHeatMap', () => {
  const original = Platform.OS
  afterEach(() => { Platform.OS = original })

  it('renders on native and web with a label naming the top muscles (en-US)', async () => {
    for (const os of ['ios', 'web'] as const) {
      Platform.OS = os
      const { getByLabelText, unmount } = await render(
        <BodyHeatMap muscles={[{ muscle: 'chest', sets: 30 }, { muscle: 'biceps', sets: 20 }, { muscle: 'quadriceps', sets: 10 }, { muscle: 'calves', sets: 1 }]} />,
      )
      const el = getByLabelText(/Chest, Biceps, Quadriceps/)
      expect(el).toBeTruthy()
      await unmount()
    }
  })

  it('renders with no muscles', async () => {
    const { toJSON } = await render(<BodyHeatMap muscles={[]} />)
    expect(toJSON()).toBeTruthy()
  })
})
