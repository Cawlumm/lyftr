// The bar on this page: three pairs from the visitor's sets, one for each part read.
export const PLATES = [45, 45, 45, 35, 25, 10] as const;
export const BAR = 45;
export const FULL = BAR + 2 * PLATES.reduce<number>((sum, p) => sum + p, 0);

/** A plate picture's width and height, in hundredths of the mascot's box. */
const SIZE: Record<number, [number, number]> = { 45: [5.8, 30], 35: [5.2, 26.6], 25: [4.7, 23.4], 10: [4, 18] };
const GAP = 0.45;

/** Where each plate stands along one side of the bar, from the hand outwards. */
export function stack(scale = 1, start = 1.2) {
  let x = start;
  return PLATES.map((weight) => {
    const [w, h] = SIZE[weight];
    const at = { weight, x: x * scale, w: w * scale, h: h * scale };
    x += w + GAP;
    return at;
  });
}
