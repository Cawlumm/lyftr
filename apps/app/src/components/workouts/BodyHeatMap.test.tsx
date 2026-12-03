import { render } from '@testing-library/react-native'
import { Platform } from 'react-native'
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

import { BodyHeatMap, bucketSets } from './BodyHeatMap'

describe('bucketSets', () => {
  it('sums sets per slug and scales against the busiest region', () => {
    const out = bucketSets([{ muscle: 'chest', sets: 40 }, { muscle: 'biceps', sets: 10 }, { muscle: 'biceps', sets: 0 }])
    const by = Object.fromEntries(out.map((d) => [d.slug, d.intensity]))
    expect(by.chest).toBe(4)
    expect(by.biceps).toBe(1)
  })
  it('is empty with no sets', () => {
    expect(bucketSets([])).toEqual([])
    expect(bucketSets([{ muscle: 'chest', sets: 0 }])).toEqual([])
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
