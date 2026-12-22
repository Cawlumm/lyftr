import { render, screen } from '@testing-library/react-native'

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
let mockScale = 1
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: 390, height: 844, scale: 3, fontScale: mockScale }) }))

import { ROW, stillShapes } from '../progress/liftLayout'
import { SetPlates } from './SetPlates'

afterEach(() => { mockScale = 1 })

describe('dumbbells', () => {
  it('stay inside their box at every weight, alone or as a pair', () => {
    for (const lbs of [0, 5, 60, 150, 250, 500, 2000]) {
      for (const one of [true, false]) {
        for (const shape of stillShapes({ kind: 'dumbbells', lbs, count: 1, one }, 230, ROW.tall, false)) {
          if (!('image' in shape)) continue
          expect(shape.y).toBeGreaterThanOrEqual(0)
          expect(shape.y + shape.h).toBeLessThanOrEqual(ROW.tall.box)
        }
      }
    }
  })
})

describe('the day beside the plates', () => {
  const row = () => render(<SetPlates day="Wednesday" sets={[{ weight: 100, reps: 5 }]} best={-1} unit="lbs" href="/workouts/1" label="Wednesday" />)

  it('has a column wide enough for the longest day said whole', async () => {
    await row()
    expect(screen.getByText('Wednesday').parent!.props.style).toEqual({ width: 86 })
  })

  it('takes a line of its own at large text', async () => {
    mockScale = 2
    await row()
    expect(screen.getByText('Wednesday').parent!.props.style).toBeUndefined()
  })
})
