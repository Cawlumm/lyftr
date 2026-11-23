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
