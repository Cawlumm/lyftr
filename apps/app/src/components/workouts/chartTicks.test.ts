import { niceScale, pickXTicks } from './chartTicks'

const FONT = 10
const w = (labels: string[]) => labels.map((l) => l.length * FONT * 0.6)
const overlaps = (xs: number[], ws: number[], idx: number[], gap: number) => {
  const last = xs.length - 1
  const b = idx.map((i) => (i === 0 ? [xs[i], xs[i] + ws[i]] : i === last ? [xs[i] - ws[i], xs[i]] : [xs[i] - ws[i] / 2, xs[i] + ws[i] / 2]))
  return b.some((x, k) => k > 0 && x[0] - b[k - 1][1] < gap)
}

describe('pickXTicks', () => {
  it('keeps first and last for two points', () => {
    expect(pickXTicks([48, 300], [20, 20], 48, 348)).toEqual([0, 1])
  })

  it('handles empty and single', () => {
    expect(pickXTicks([], [], 0, 100)).toEqual([])
    expect(pickXTicks([10], [20], 0, 100)).toEqual([0])
  })

  it('keeps every tick when there is room', () => {
    const xs = [40, 140, 240, 340]
    expect(pickXTicks(xs, [20, 20, 20, 20], 40, 340)).toEqual([0, 1, 2, 3])
  })

  it('#286: ~100 points at 360dp never collide and keep first and last', () => {
    const n = 100
    const labels = Array.from({ length: n }, (_, i) => (i === 98 ? '6/27' : i === 99 ? '7/5' : `${(i % 12) + 1}/${(i % 28) + 1}`))
    const left = 48, right = 348
    const xs = labels.map((_, i) => left + (i * (right - left)) / (n - 1))
    const ws = w(labels)
    const idx = pickXTicks(xs, ws, left, right)
    expect(idx[0]).toBe(0)
    expect(idx[idx.length - 1]).toBe(n - 1)
    expect(idx).not.toContain(98)
    expect(overlaps(xs, ws, idx, 8)).toBe(false)
  })

  it('drops the previous tick when the last collides with it', () => {
    const xs = [0, 90, 100]
    expect(pickXTicks(xs, [20, 30, 20], 0, 100)).toEqual([0, 2])
  })

  it('tiny widths still return first and last', () => {
    const xs = [0, 2, 4, 6]
    expect(pickXTicks(xs, [30, 30, 30, 30], 0, 6)).toEqual([0, 3])
  })
})

describe('niceScale', () => {
  it('gives a narrow range room, so a one-rep change looks like one', () => {
    const { lo, hi, ticks } = niceScale(11, 12, 3, true, 4)
    expect(hi - lo).toBeGreaterThanOrEqual(4)
    expect(lo).toBeLessThanOrEqual(11)
    expect(hi).toBeGreaterThanOrEqual(12)
    expect(ticks.every(Number.isInteger)).toBe(true)
  })
  it('never widens non-negative data below zero', () => {
    expect(niceScale(0, 1, 3, true, 4).lo).toBe(0)
  })

  it('lands on fractional ticks by default', () => {
    expect(niceScale(8, 9).ticks).toEqual([8, 8.5, 9])
  })

  it('integerTicks keeps every tick whole with a step of at least 1', () => {
    const { ticks, lo, hi } = niceScale(8, 9, 3, true)
    expect(ticks).toEqual([8, 9])
    expect([lo, hi]).toEqual([8, 9])
    expect(niceScale(3, 41, 3, true).ticks.every(Number.isInteger)).toBe(true)
  })
})
