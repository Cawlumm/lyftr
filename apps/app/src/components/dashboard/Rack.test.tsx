import { render, screen } from '@testing-library/react-native'
import { Rack, rackSize } from './Rack'
import type { RackDay } from './week'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'))

const TODAY = '2026-12-22'
const show = (day: Partial<RackDay>) =>
  render(<Rack days={[{ day: TODAY, groups: [3, 2], how: 'plan', ...day }]} today={TODAY} size={rackSize({ wide: false, short: false })} />)
const plates = () => JSON.stringify(screen.toJSON()).match(/"type":"Image"/g)?.length ?? 0

describe('a day on the rack', () => {
  it('draws no plate for a set that is not done, only its empty place', async () => {
    await show({})
    expect(plates()).toBe(0)
    expect(screen.getByTestId('rack-planned')).toBeTruthy()
  })

  it('fills from below as sets are done', async () => {
    await show({ filled: [2, 0] })
    expect(plates()).toBe(2)
    expect(screen.getByTestId('rack-planned')).toBeTruthy()
  })

  it('is all plates once the workout is done', async () => {
    await show({ how: 'done' })
    expect(plates()).toBe(5)
    expect(screen.queryByTestId('rack-planned')).toBeNull()
  })
})
