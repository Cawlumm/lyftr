import { barGone, keepBarSpot, lastBarSpot } from './barSpot'

const SPOT = { x: 230, y: 90, scale: 0.18, load: 1 }

describe('where the workout left its bar', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('is known while the bar is up, however long that is, and just after it goes', () => {
    keepBarSpot(SPOT)
    jest.advanceTimersByTime(3_600_000)
    expect(lastBarSpot()).toEqual(SPOT)
    barGone()
    jest.advanceTimersByTime(500)
    expect(lastBarSpot()).toEqual(SPOT)
  })

  it('is forgotten when the bar went for another reason, a while ago', () => {
    keepBarSpot(SPOT)
    barGone()
    jest.advanceTimersByTime(5_000)
    expect(lastBarSpot()).toBeNull()
  })
})
