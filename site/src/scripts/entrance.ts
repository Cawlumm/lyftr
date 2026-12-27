// The mascot runs in and skids to his place, drawn on a canvas round the still picture of him.
// The same pieces and path as the app's welcome screen (apps/app/assets/brand/entrance), coarser.
// If his pictures are late he simply stands there.

type Piece = number[];
interface Entrance {
  f: [number, number];
  g: [number, number];
  path: Record<'x' | 'up' | 'size' | 'turn' | 'squash', [number, number][]>;
  shadow: number[][];
  frames: [number, string][];
  pics: Record<string, number[]>;
  pieces: Piece[];
  foot: number;
  fade: number[][];
}

const LATE_MS = 1400;
const LAND_MS = 2645;
const END_MS = 2720;
// The canvas, in sides of the still picture: how far it reaches past it.
const LEFT = 0.95;
const UP = 0.5;
const WIDE = 2.1;
const TALL = 1.62;

/** A smooth curve through the keys that never overshoots (Fritsch-Carlson). */
function spline(k: [number, number][]) {
  const n = k.length;
  const dx: number[] = [];
  const m: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = k[i + 1][0] - k[i][0];
    s[i] = (k[i + 1][1] - k[i][1]) / dx[i];
  }
  m[0] = s[0];
  for (let i = 1; i < n - 1; i++) {
    m[i] = s[i - 1] * s[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / s[i - 1] + (dx[i] + 2 * dx[i - 1]) / s[i]);
  }
  m[n - 1] = 0;
  return (t: number) => {
    if (t <= k[0][0]) return k[0][1];
    if (t >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (k[i + 1][0] < t) i++;
    const h = dx[i];
    const u = (t - k[i][0]) / h;
    const a = 1 - u;
    return (1 + 2 * u) * a * a * k[i][1] + u * a * a * h * m[i] + u * u * (3 - 2 * u) * k[i + 1][1] - u * u * a * h * m[i + 1];
  };
}

const linear = (k: number[][], column: number) => (t: number) => {
  let i = 0;
  while (i < k.length - 2 && k[i + 1][0] < t) i++;
  const u = Math.min(1, Math.max(0, (t - k[i][0]) / (k[i + 1][0] - k[i][0])));
  return k[i][column] + (k[i + 1][column] - k[i][column]) * u;
};

export async function entrance(still: HTMLImageElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  const picture = (src: string) =>
    new Promise<HTMLImageElement>((ok, no) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = no;
      img.src = src;
    });
  const all = Promise.all([
    fetch(`${base}landing/entrance.json`).then((r) => r.json() as Promise<Entrance>),
    picture(`${base}landing/run.webp`),
    picture(`${base}landing/hello.webp`),
  ]).catch(() => null);
  still.style.visibility = 'hidden';
  const got = await Promise.race([all, new Promise<null>((r) => setTimeout(r, LATE_MS, null))]);
  if (!got) {
    still.style.visibility = '';
    return;
  }
  const [d, ...sheets] = got;
  const side = still.clientWidth;
  const dense = Math.min(2, devicePixelRatio);
  const canvas = document.createElement('canvas');
  canvas.width = WIDE * side * dense;
  canvas.height = TALL * side * dense;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = `position:absolute;left:${-LEFT * side}px;top:${-UP * side}px;width:${WIDE * side}px;height:${TALL * side}px;max-width:none;pointer-events:none`;
  still.after(canvas);
  const g = canvas.getContext('2d')!;
  const [gx, gy] = d.g;
  const at = {
    x: spline(d.path.x),
    up: spline(d.path.up),
    size: spline(d.path.size),
    turn: spline(d.path.turn),
    squash: spline(d.path.squash),
    shadowX: linear(d.shadow, 1),
    shadowW: linear(d.shadow, 2),
    shadowA: linear(d.shadow, 3),
    fade: linear(d.fade, 1),
  };
  const edge = 1.5;
  const piece = (i: number) => {
    const [s, x, y, w, h, left, top, pw, ph] = d.pieces[i];
    const f = d.f[s];
    const ex = (edge * pw) / w;
    const ey = (edge * ph) / h;
    g.drawImage(sheets[s], (x - edge) * f, (y - edge) * f, (w + 2 * edge) * f, (h + 2 * edge) * f, (left - ex) * side, (top - ey) * side, (pw + 2 * ex) * side, (ph + 2 * ey) * side);
  };
  const draw = (t: number) => {
    g.setTransform(dense, 0, 0, dense, 0, 0);
    g.clearRect(0, 0, WIDE * side, TALL * side);
    g.translate(LEFT * side, UP * side);
    const x = at.x(t);
    const up = at.up(t);
    const size = at.size(t);
    const turn = at.turn(t);
    const squash = t >= LAND_MS ? at.squash(t) : 0;
    const rise = (1 - size) * 0.36;
    const r = (at.shadowW(t) * side) / 2;
    const shadow = g.createRadialGradient(0, 0, 0, 0, 0, r);
    g.save();
    g.translate((gx + at.shadowX(t)) * side, (gy - rise) * side);
    g.scale(1, 0.16);
    const dark = document.documentElement.dataset.theme === 'dark';
    shadow.addColorStop(0, dark ? `rgba(0,0,0,${0.5 * at.shadowA(t)})` : `rgba(20,60,110,${0.3 * at.shadowA(t)})`);
    shadow.addColorStop(1, 'rgba(20,60,110,0)');
    g.fillStyle = shadow;
    g.fillRect(-r, -r, 2 * r, 2 * r);
    g.restore();
    if (t < LAND_MS && at.fade(t) > 0) {
      g.save();
      g.globalAlpha = at.fade(t);
      g.translate((x + gx) * side, (gy - rise) * side);
      g.scale(size, size);
      g.translate(-gx * side, -gy * side);
      piece(d.foot);
      g.restore();
    }
    const pivot = (gx + (turn > 0 ? 0.2 : -0.2) * size) * side;
    g.translate(x * side, -(up + rise) * side);
    g.translate(pivot, gy * side);
    g.rotate((turn * Math.PI) / 180);
    g.translate(gx * side - pivot, 0);
    g.scale(size * (1 + 0.7 * squash), size * (1 - squash));
    g.translate(-gx * side, -gy * side);
    if (t >= LAND_MS) g.drawImage(still, 0, 0, side, side);
    else {
      let i = 0;
      while (i + 1 < d.frames.length && d.frames[i + 1][0] <= t) i++;
      d.pics[d.frames[i][1]]?.forEach(piece);
    }
  };
  const from = performance.now();
  const step = () => {
    const t = performance.now() - from;
    if (t >= END_MS) {
      still.style.visibility = '';
      canvas.remove();
      return;
    }
    draw(t);
    requestAnimationFrame(step);
  };
  step();
}
