// The one bar: which plates are on it, the mascot who lifts it, and the rows the visitor's sets
// make. Every place that shows the bar draws from the same answer, `isOn`.
import { BAR, PLATES } from './plates';
import type { LiftSet, SetChange } from './set-screen';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as unknown as T;
const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll(s)] as unknown as T[];
const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

// The hands' place and tilt in each of the 18 frames of landing/lift.webp, and when each begins.
const FRAMES = {
  x: [0.169, 0.1683, 0.1685, 0.1689, 0.1691, 0.1691, 0.1691, 0.166, 0.164, 0.1643, 0.17, 0.1759, 0.1805, 0.1792, 0.1808, 0.1817, 0.1798, 0.1794],
  y: [0.7376, 0.7371, 0.7539, 0.7737, 0.7857, 0.7867, 0.7869, 0.7558, 0.6562, 0.5019, 0.3592, 0.2617, 0.2206, 0.2435, 0.3016, 0.2797, 0.2392, 0.2461],
  a: [3, 3, 3, 3, 3, 3, 3, 1.5, 0, 0, 0, 2.8, 7.5, 7.3, 4.0, 4.9, 6.3, 5.4],
  t: [0, 140, 220, 300, 380, 430, 480, 530, 575, 615, 655, 700, 770, 820, 880, 960, 1060, 1200],
};
const TOP = FRAMES.t.length - 1;

const passed = new Set<number>();
let sets: LiftSet[] = [];
const isOn = (i: number) => passed.has(i) || i < sets.length;
const total = () => BAR + 2 * PLATES.reduce<number>((n, p, i) => n + (isOn(i) ? p : 0), 0);
const pair = (box: Element, i: number) => $$(`[data-i="${i}"]`, box);

let fetched: Promise<unknown> | undefined;
const sheet = () =>
  (fetched ||= new Promise((ready) => {
    const img = new Image();
    img.onload = ready;
    img.src = `${base}landing/lift.webp`;
  }));

function mascot(box: HTMLElement) {
  const body = $('.body', box);
  const sides = $$('.side', box);
  let run = 0;
  const frame = (i: number) => {
    body.style.backgroundPosition = `${(i % 6) * 20}% ${Math.floor(i / 6) * 50}%`;
    for (const s of sides) {
      s.style.setProperty('--x', `${FRAMES.x[i] * 100}cqw`);
      s.style.setProperty('--y', `${FRAMES.y[i] * 100}cqw`);
      s.style.setProperty('--a', `${FRAMES.a[i]}deg`);
    }
  };
  frame(0);
  return {
    show(count: number, on: (i: number) => boolean) {
      for (let i = 0; i < count; i++) {
        for (const e of pair(box, i)) e.classList.toggle(e.matches('.p') ? 'on' : 'off', on(i));
      }
    },
    async up() {
      const me = ++run;
      await sheet();
      if (me !== run) return;
      box.classList.add('on');
      if (still) return frame(TOP);
      const from = performance.now();
      let was = -1;
      const step = () => {
        if (me !== run) return;
        const t = performance.now() - from;
        let i = 0;
        while (i < TOP && FRAMES.t[i + 1] <= t) i++;
        if (i !== was) frame((was = i));
        if (i < TOP) requestAnimationFrame(step);
      };
      step();
    },
    down() {
      run++;
      frame(0);
    },
    nod() {
      box.classList.remove('nod');
      void box.offsetWidth;
      box.classList.add('nod');
    },
  };
}

export function initBar() {
  const first = $('#him1');
  const one = mascot(first);
  const two = mascot($('#him2'));
  const strip = $('.dock');
  const exercise = $('#set').dataset.exercise!;
  const before = { w: Number($('#set').dataset.lastW), r: Number($('#set').dataset.lastR) };

  const yours = () => one.show(3, (i) => i < sets.length);

  // A set done: a pair of plates flies from the big plate to his bar.
  const fly = (i: number, face: HTMLElement) => {
    const from = face.getBoundingClientRect();
    pair(first, i)
      .filter((e) => e.matches('.p'))
      .forEach((e, k) => {
        const to = e.getBoundingClientRect();
        const copy = e.cloneNode() as HTMLElement;
        const x = from.left + from.width / 2 - to.left - to.width / 2;
        const y = from.top + from.height * 0.16 - to.top - to.height / 2;
        copy.className = '';
        copy.style.cssText = `position:fixed;left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px;z-index:20;pointer-events:none`;
        document.body.append(copy);
        e.style.opacity = '0';
        const done = () => {
          copy.remove();
          e.style.opacity = '';
        };
        copy
          .animate(
            [
              { transform: `translate(${x}px,${y}px) scale(.7)`, opacity: 0 },
              { transform: `translate(${x * 0.86}px,${y * 0.86 - 46}px) scale(.9)`, opacity: 1, offset: 0.22 },
              { transform: `translate(${x * 0.3}px,${y * 0.3 - 64}px)`, offset: 0.66 },
              { transform: 'none' },
            ],
            { duration: 430 + k * 50, easing: 'cubic-bezier(.3,.1,.3,1)' },
          )
          .finished.then(() => {
            done();
            if (k) one.nod();
          }, done);
      });
  };

  // The strip and the closing line.
  const paint = () => {
    PLATES.forEach((_, i) => pair(strip, i).forEach((e) => e.classList.toggle('on', isOn(i))));
    $('b', strip).textContent = `${total()} lb`;
    $('#total').textContent = String(total());
    $('#whose').textContent = sets.length
      ? `The first ${['', 'pair of plates is', 'two pairs are', 'three pairs are'][sets.length]} yours. Now go lift the rest.`
      : 'It loaded while you read. Now go lift yours.';
  };

  const load = (list: number[]) => {
    let k = 0;
    for (const i of list) {
      const was = isOn(i);
      passed.add(i);
      if (was || still) continue;
      pair(strip, i).forEach((e, side) =>
        e.animate(
          [{ transform: `translateX(${side ? 130 : -130}px)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }],
          { duration: 360, delay: 110 * k, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' },
        ),
      );
      k++;
    }
    paint();
  };

  // The visitor's sets, as the app's own export writes them (backend/stores/export.go, CSVHeader).
  const day = (ago = 0) => {
    const d = new Date(Date.now() - ago * 864e5);
    const two = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };
  const download = $<HTMLButtonElement>('#dl');
  const rows = () => {
    const row = (you: boolean, date: string, order: number, w: number, r: number) => {
      const tr = document.createElement('tr');
      if (you) tr.className = 'you';
      for (const cell of [date, exercise, order, w, r]) tr.insertCell().textContent = String(cell);
      return tr;
    };
    $('#rows').replaceChildren(
      ...[1, 2, 3].map((i) => row(false, day(4), i, before.w, before.r)),
      ...sets.map((s, i) => row(true, day(), i + 1, s.w, s.r)),
    );
    download.textContent = sets.length ? 'Download my sets as CSV' : 'Log a set first';
  };
  download.addEventListener('click', () => {
    if (!sets.length) {
      $('#lift').scrollIntoView();
      $<HTMLButtonElement>('#go').focus({ preventScroll: true });
      return;
    }
    const off = -new Date().getTimezoneOffset();
    const two = (n: number) => String(n).padStart(2, '0');
    const offset = `${off < 0 ? '-' : '+'}${two(Math.floor(Math.abs(off) / 60))}:${two(Math.abs(off) % 60)}`;
    const csv = [
      'Date,Workout Name,Duration,Exercise Name,Set Order,Weight (lb),Reps,Distance (meters),Seconds,Notes,Workout Notes,RPE,Superset,Tracking Type,Duration (s),UTC Offset',
      ...sets.map((s, i) => `${day()} 12:00:00,${exercise},10m,${exercise},${i + 1},${s.w},${s.r},0,0,,,,,weight_reps,600,${offset}`),
    ].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = 'lyftr-my-first-sets.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  });

  // Set 2: three sets and he lifts them.
  let lastLog = -1e4;
  document.addEventListener('lyftr:set', (event) => {
    const { type, sets: now, face } = (event as CustomEvent<SetChange>).detail;
    sets = now;
    if (type === 'log') {
      const quick = performance.now() - lastLog < 500;
      lastLog = performance.now();
      if (!still && !quick) fly(sets.length - 1, face);
      sheet();
      if (sets.length === 3) setTimeout(() => sets.length === 3 && one.up(), still ? 0 : 620);
    } else {
      one.down();
    }
    yours();
    rows();
    paint();
  });

  // A plate on the strip for each part passed. The three big ones for "Lift it." go on whether or
  // not anyone logged.
  const seen = (el: Element, then: () => void, options: IntersectionObserverInit) => {
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting || e.boundingClientRect.top < 0)) return;
      watch.disconnect();
      then();
    }, options);
    watch.observe(el);
  };
  for (const el of $$('[data-plate]')) {
    seen(el, () => {
      const i = Number(el.dataset.plate);
      load(i === 3 ? [0, 1, 2, 3] : [i]);
    }, { rootMargin: '0px 0px -55% 0px' });
  }
  seen($('.keep'), sheet, {});
  seen($('#him2'), () => {
    load([0, 1, 2, 3, 4, 5]);
    two.show(6, () => true);
    setTimeout(() => two.up(), still ? 0 : 250);
  }, { threshold: 0.55 });

  yours();
  two.show(6, () => still);
  paint();
  rows();
}
