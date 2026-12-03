// x-axis label picker. A label's box is anchored by position (first starts at its x, last ends at
// it, the rest are centred), so the first and last are always kept and the picker thins the middle.
function box(i: number, last: number, x: number, w: number): [number, number] {
  if (i === 0) return [x, x + w]
  if (i === last) return [x - w, x]
  return [x - w / 2, x + w / 2]
}

export function pickXTicks(xs: number[], widths: number[], plotLeft: number, plotRight: number, gap = 8): number[] {
  const n = xs.length
  if (n === 0) return []
  if (n === 1) return [0]
  const last = n - 1
  const clamp = (b: [number, number]): [number, number] => {
    const w = b[1] - b[0]
    const l = Math.min(Math.max(b[0], plotLeft), Math.max(plotLeft, plotRight - w))
    return [l, l + w]
  }
  const boxes = xs.map((x, i) => clamp(box(i, last, x, widths[i] ?? 0)))
  const kept: number[] = [0]
  for (let i = 1; i < last; i++) {
    const prev = boxes[kept[kept.length - 1]]
    if (boxes[i][0] - prev[1] >= gap && boxes[last][0] - boxes[i][1] >= gap) kept.push(i)
  }
  while (kept.length > 1 && boxes[last][0] - boxes[kept[kept.length - 1]][1] < gap) kept.pop()
  kept.push(last)
  return kept
}

// Round `x` to a "nice" 1/2/5/10 magnitude — the classic axis-tick heuristic, so the Y
// scale lands on human numbers (200 / 220 / 240) instead of raw data min/max.
function niceNum(x: number, round: boolean): number {
  const exp = Math.floor(Math.log10(x))
  const frac = x / Math.pow(10, exp)
  let nf: number
  if (round) nf = frac < 1.5 ? 1 : frac < 3 ? 2 : frac < 7 ? 5 : 10
  else nf = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10
  return nf * Math.pow(10, exp)
}

// A padded, rounded [lo, hi] domain + evenly-spaced tick values for the Y axis.
// `integer` keeps every tick a whole number (rep counts): the step is never below 1.
// `minSpan` widens a narrow range around its middle (never below 0 for non-negative data), so
// a one-rep wobble between 11 and 12 doesn't fill the whole plot like a collapse.
export function niceScale(min: number, max: number, count = 3, integer = false, minSpan = 0): { lo: number; hi: number; ticks: number[] } {
  if (max - min < minSpan) {
    const mid = (min + max) / 2
    const floor = min >= 0 ? 0 : -Infinity
    const lo0 = Math.max(floor, mid - minSpan / 2)
    min = lo0
    max = lo0 + minSpan
  }
  if (max - min < 1e-9) return { lo: min - 1, hi: min + 1, ticks: [min] } // flat line
  const raw = niceNum((max - min) / (count - 1), true)
  const step = integer ? Math.max(1, Math.round(raw)) : raw
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)
  return { lo, hi, ticks }
}
