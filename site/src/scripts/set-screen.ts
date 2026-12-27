export interface LiftSet { w: number; r: number }
export interface SetChange { type: 'log' | 'undo' | 'reset'; sets: LiftSet[]; face: HTMLElement }

const SETS = 3;
const REST_SECONDS = 90;
const LIMIT = { w: [45, 495], r: [1, 30] } as const;
/** Hold a grip this long and it runs, one step every so often. */
const HOLD_MS = 380;
const EVERY_MS = 110;

const number = (n: number) => n.toLocaleString('en-US');
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function initSetScreen(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(s: string) => root.querySelector(s) as unknown as T;
  const $$ = <T extends Element = HTMLElement>(s: string) => [...root.querySelectorAll(s)] as unknown as T[];
  const last = { w: Number(root.dataset.lastW), r: Number(root.dataset.lastR) };
  const now = { w: Number(root.dataset.w), r: Number(root.dataset.r) };
  const sets: LiftSet[] = [];
  const face = $('#face');
  const go = $<HTMLButtonElement>('#go');
  const marks = $$<SVGRectElement>('.rim rect');
  let rest = 0;
  let restOf = REST_SECONDS;
  let ticking: ReturnType<typeof setInterval> | undefined;

  const tell = (type: SetChange['type']) =>
    root.dispatchEvent(new CustomEvent<SetChange>('lyftr:set', { bubbles: true, detail: { type, sets: [...sets], face } }));
  const say = (words: string) => ($('#live').textContent = words);

  const paintRest = () => {
    const on = rest > 0;
    $('#resting').hidden = !on;
    $('#restline').hidden = on || sets.length === SETS;
    $('#clock').textContent = clock(rest);
    root.classList.toggle('resting', on);
    marks.forEach((m, i) => m.classList.toggle('off', i < 60 - (rest / restOf) * 60));
  };
  const stopRest = () => {
    clearInterval(ticking);
    rest = 0;
    paintRest();
  };
  const startRest = () => {
    clearInterval(ticking);
    rest = restOf = REST_SECONDS;
    ticking = setInterval(() => {
      rest -= 1;
      if (rest <= 0) stopRest();
      else paintRest();
    }, 1000);
    paintRest();
  };

  const than = () => {
    const best = Math.max(...sets.map((s) => s.w));
    const more = best - last.w;
    return `${number(best)} lb, ${more ? `${more > 0 ? 'up' : 'down'} ${Math.abs(more)} lb` : 'same as last time'}`;
  };

  const paint = () => {
    const done = sets.length === SETS;
    root.classList.toggle('closed', done);
    $('#w').textContent = String(now.w);
    $('#r').textContent = String(now.r);
    $<HTMLButtonElement>('#undo').disabled = !sets.length;
    $$<HTMLButtonElement>('.g').forEach((g) => (g.disabled = done));
    $$('.place').forEach((p, i) => {
      p.classList.toggle('full', i < sets.length);
      p.classList.toggle('now', i === sets.length);
    });
    go.textContent = done ? 'Go again' : `Set ${sets.length + 1} done`;
    $('#setof').textContent = `Set ${Math.min(sets.length + 1, SETS)} of ${SETS}`;
    $('#than').textContent = done ? than() : '';
    $('#sum').textContent = done ? `${number(sets.reduce((t, s) => t + s.w * s.r, 0))} lb in all` : '';
  };

  const bump = (f: keyof LiftSet, by: number) => {
    now[f] = Math.min(LIMIT[f][1], Math.max(LIMIT[f][0], now[f] + by));
    paint();
    say(`${now.w} pounds, ${now.r} reps`);
  };

  for (const grip of $$<HTMLButtonElement>('.g')) {
    const f = grip.dataset.f as keyof LiftSet;
    const by = Number(grip.dataset.d);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let held = false;
    grip.addEventListener('pointerdown', () => {
      held = false;
      const run = () => {
        held = true;
        bump(f, by);
        timer = setTimeout(run, EVERY_MS);
      };
      timer = setTimeout(run, HOLD_MS);
    });
    for (const end of ['pointerup', 'pointerleave', 'pointercancel']) grip.addEventListener(end, () => clearTimeout(timer));
    grip.addEventListener('click', () => {
      if (!held) bump(f, by);
      held = false;
    });
  }

  go.addEventListener('click', () => {
    if (sets.length === SETS) {
      sets.length = 0;
      stopRest();
      paint();
      say('Back to set 1');
      tell('reset');
      return;
    }
    sets.push({ ...now });
    const plate = $('.plate .in');
    plate.classList.remove('dip');
    void (plate as HTMLElement).offsetWidth;
    plate.classList.add('dip');
    paint();
    if (sets.length === SETS) stopRest();
    else startRest();
    say(sets.length === SETS ? 'Bench Press done. He lifts your bar.' : `Set ${sets.length} logged, ${now.w} pounds, ${now.r} reps`);
    tell('log');
  });

  $('#undo').addEventListener('click', () => {
    sets.pop();
    stopRest();
    paint();
    say(`Set ${sets.length + 1} taken back`);
    tell('undo');
    // The button that had the focus is now off.
    if (!sets.length) go.focus({ preventScroll: true });
  });

  for (const button of $$<HTMLButtonElement>('[data-rest]')) {
    button.addEventListener('click', () => {
      const by = button.dataset.rest!;
      rest = by === 'skip' ? 0 : Math.max(0, rest + Number(by));
      restOf = Math.max(restOf, rest);
      if (rest) paintRest();
      else {
        stopRest();
        go.focus({ preventScroll: true });
      }
    });
  }

  paint();
}
