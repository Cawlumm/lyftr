// The dotted way from one plate to the next: where its dots lie. It leaves the lower end and reaches
// the upper one straight, and crosses between them halfway, in the space between two plates, so it
// stays clear of the names beside them.

export interface Point { x: number; y: number }

const SPACING = 14

export function trail(from: Point, to: Point): Point[] {
  const mid = (from.y + to.y) / 2
  const at = (k: number): Point => {
    const u = 1 - k
    const [a, b, c, d] = [u * u * u, 3 * u * u * k, 3 * u * k * k, k * k * k]
    return { x: (a + b) * from.x + (c + d) * to.x, y: a * from.y + (b + c) * mid + d * to.y }
  }
  // Evenly spaced along the curve, not along its parameter.
  const points = Array.from({ length: 61 }, (_, i) => at(i / 60))
  const lengths = points.map((p, i) => (i ? Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0))
  const total = lengths.reduce((a, b) => a + b, 0)
  const count = Math.max(2, Math.floor(total / SPACING) + 1)
  const gap = total / (count - 1)
  const dots: Point[] = []
  for (let i = 0, run = 0; i < points.length && dots.length < count - 1; i++) {
    run += lengths[i]
    if (run >= dots.length * gap) dots.push(points[i])
  }
  return [...dots, to]
}
