import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const repo = (path: string) => readFileSync(resolve(import.meta.dirname, '../..', path), 'utf8').replace(/\r\n/g, '\n');

const WIDTHS = [320, 390, 768, 1280];
const THEMES = ['light', 'dark'] as const;
const DOCS = ['/getting-started/', '/self-hosting/', '/configuration/', '/faq/', '/mobile/', '/support/'];
const PAGES = ['/', ...DOCS, '/https/', '/backups/', '/troubleshooting/', '/exercise-library/', '/privacy/', '/terms/', '/delete-account/'];
const FIRST_SCREEN_BYTES = 450 * 1024;

/** Scrolls to the foot in steps, so everything that waits to be seen has been seen. */
async function readToTheEnd(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= height; y += 300) {
    await page.evaluate((to) => scrollTo({ top: to, behavior: 'instant' }), y);
    await page.waitForTimeout(40);
  }
}

const logThree = async (page: Page) => {
  for (let i = 0; i < 3; i++) await page.locator('#go').press('Enter');
};

test('three sets by keyboard: six plates on his bar, 315 lb, three rows, the export columns', async ({ page }) => {
  await page.goto('/');
  await page.locator('#go').focus();
  await page.keyboard.press('Enter');
  await page.locator('[aria-label="Increase Weight"]').press('Enter');
  await page.locator('#go').press('Enter');
  await page.locator('#go').press('Enter');
  await expect(page.locator('#him1 .p.on')).toHaveCount(6);
  await expect(page.locator('#him1')).toHaveClass(/\bon\b/);
  await expect(page.locator('.dock b')).toHaveText('315 lb');
  await expect(page.locator('#rows tr.you')).toHaveCount(3);
  await expect(page.locator('#go')).toHaveText('Go again');

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#dl').click()]);
  const csv = readFileSync(await download.path(), 'utf8').split('\n');
  // CSVHeader in backend/stores/export.go; the weight column names the unit.
  const header = repo('backend/stores/export.go').match(/func CSVHeader[\s\S]*?return \[\]string\{([\s\S]*?)\}\n\}/)![1];
  const columns = header
    .replace(/"Weight \(" \+ csvWeightUnit\(weightUnit\) \+ "\)"/, '"Weight (lb)"')
    .replace(/"Distance \(" \+ csvDistanceUnit\(distanceUnit\) \+ "\)"/, '"Distance (mi)"')
    .match(/"[^"]*"/g)!
    .map((c) => c.slice(1, -1));
  expect(columns).toHaveLength(16);
  expect(csv[0].split(',')).toEqual(columns);
  expect(csv).toHaveLength(4);
  for (const row of csv.slice(1)) expect(row.split(',')).toHaveLength(16);
});

test('read to the end without logging: the strip and the total say 455 lb', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await readToTheEnd(page);
  await expect(page.locator('.dock b')).toHaveText('455 lb');
  await expect(page.locator('#total')).toHaveText('455');
  await expect(page.locator('#whose')).toContainText('while you read');
  await expect(page.locator('#him2 .p.on')).toHaveCount(12);
});

test('three taps at once, then undo: two sets', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) document.getElementById('go')!.click();
    document.getElementById('undo')!.click();
  });
  await expect(page.locator('#rows tr.you')).toHaveCount(2);
  await expect(page.locator('#him1 .p.on')).toHaveCount(4);
  await expect(page.locator('#go')).toHaveText('Set 3 done');
});

test('Reduce Motion: he stands, no canvas, no waiting', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#run')).toBeVisible();
  await expect(page.locator('.run canvas')).toHaveCount(0);
  await logThree(page);
  await expect(page.locator('#him1')).toHaveClass(/\bon\b/, { timeout: 500 });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('headline, commands and bar are there, and no dead buttons', async ({ page }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toContainText('fun to come back to');
      await expect(page.locator('.code pre')).toContainText('docker compose');
      await expect(page.locator('#him1')).toBeVisible();
      await expect(page.locator('.dock b')).toHaveText('455 lb');
      await expect(page.locator('button:visible')).toHaveCount(0);
    }
  });
});

/** What is wrong with the page as drawn: too wide, too small to hit, too faint to read. */
function inspect(page: Page, landing: boolean) {
  return page.evaluate((landing) => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const light = (c: number[]) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const over = document.documentElement.scrollWidth - innerWidth;
    const small: string[] = [];
    // The docs' own controls that this theme dresses; text links inside sentences are exempt.
    const targets = landing
      ? 'a,button'
      : 'header.header a,header.header button,.sidebar-content a,.sidebar-content summary,mobile-starlight-toc summary,.pagination-links a,.expressive-code .copy button,.ways a';
    for (const e of document.querySelectorAll<HTMLElement>(targets)) {
      const box = e.getBoundingClientRect();
      if (!box.width || !e.checkVisibility({ visibilityProperty: true }) || e.matches('.skip') || (e.closest('p,td') && !e.matches('.pill,button'))) continue;
      if (box.height < 43.5 || box.width < 43.5) small.push(`${e.textContent!.trim().slice(0, 20) || e.ariaLabel} ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
    const faint: Record<string, string> = {};
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walk.nextNode()); ) {
      const e = node.parentElement!;
      const words = node.textContent!.trim();
      if (!words || e.closest('script,style,.skip,.sr,.sr-only,:disabled,[hidden],starlight-select,select') || !e.getClientRects().length) continue;
      if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // The plate is a picture: its mid tone stands for it.
      let under: number[][] = e.closest('.plate .in') ? [[28, 160, 185]] : [];
      for (let x: Element | null = e; x && !under.length; x = x.parentElement) {
        const s = getComputedStyle(x);
        if (s.backgroundImage.includes('gradient')) {
          under = [...s.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map((m) => rgb(m[0])).filter((v) => v.length < 4 || v[3] > 0.9);
        } else {
          const v = rgb(s.backgroundColor);
          if (v.length === 3 || v[3] > 0.9) under = [v];
        }
      }
      if (!under.length) under = [rgb(getComputedStyle(document.body).backgroundColor)];
      const s = getComputedStyle(e);
      // Canvas turns any CSS colour (oklab, color-mix) into the numbers it paints.
      const c = document.createElement('canvas').getContext('2d')!;
      c.fillStyle = s.color;
      c.fillRect(0, 0, 1, 1);
      const ink = light([...c.getImageData(0, 0, 1, 1).data]);
      const size = parseFloat(s.fontSize);
      const big = size >= 24 || (size >= 18.6 && Number(s.fontWeight) >= 700);
      const worst = Math.min(...under.map((v) => (Math.max(ink, light(v)) + 0.05) / (Math.min(ink, light(v)) + 0.05)));
      if (worst < (big ? 3 : 4.5)) faint[words.slice(0, 30)] = worst.toFixed(2);
    }
    return { over: Math.max(0, over), small, faint };
  }, landing);
}

for (const theme of THEMES) {
  test(`four widths, ${theme}: nothing wider than the window, targets 44 px, contrast AA`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const found: Record<string, unknown> = {};
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width > 700 ? 800 : 740 });
      for (const path of ['/', ...DOCS]) {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        const result = await inspect(page, path === '/');
        if (result.over || result.small.length || Object.keys(result.faint).length) found[`${path} ${width}`] = result;
      }
    }
    expect(found).toEqual({});
  });
}

test('a jump to #own lands below the strip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#own');
  await page.waitForTimeout(800);
  const [strip, heading] = await page.evaluate(() => [
    document.querySelector('.dock')!.getBoundingClientRect().bottom,
    document.querySelector('#own h3')!.getBoundingClientRect().top,
  ]);
  expect(heading).toBeGreaterThanOrEqual(strip);
  expect(heading).toBeLessThan(400);
});

test("the page's commands are the README's, letter for letter", async ({ page }) => {
  await page.goto('/');
  const shown = (await page.locator('.code code').textContent())!;
  expect(shown).toContain('docker compose');
  expect(repo('README.md')).toContain('```bash\n' + shown + '\n```');
});

test('the first screen weighs under 450 KB', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const loads: Promise<{ url: string; bytes: number }>[] = [];
  page.on('response', (r) => loads.push(r.body().then((b) => ({ url: r.url(), bytes: b.length }), () => ({ url: r.url(), bytes: 0 }))));
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);
  // Pictures the browser fetched ahead of a scroll are not the first screen: lazy ones below the fold.
  const ahead = new Set(
    await page.evaluate(() => {
      const lazy = [...document.querySelectorAll('img')].filter((i) => i.loading === 'lazy');
      const seen = new Set(lazy.filter((i) => i.getBoundingClientRect().top < innerHeight).map((i) => i.src));
      return lazy.map((i) => i.src).filter((src) => !seen.has(src));
    }),
  );
  const bytes = (await Promise.all(loads)).reduce((sum, l) => sum + (ahead.has(l.url) ? 0 : l.bytes), 0);
  console.log(`first screen: ${Math.round(bytes / 1024)} KB`);
  expect(bytes).toBeLessThan(FIRST_SCREEN_BYTES);
});

test('every link on every page answers, and so does every #anchor', async ({ page }) => {
  test.setTimeout(120_000);
  const links = new Set<string>();
  for (const path of PAGES) {
    await page.goto(path);
    for (const href of await page.locator('a[href], img[src], link[href]').evaluateAll((all) =>
      all.map((e) => (e as HTMLAnchorElement).href || (e as HTMLImageElement).src),
    )) {
      const url = new URL(href);
      if (url.hostname === 'localhost' && url.port === new URL(page.url()).port) links.add(url.pathname + url.hash);
    }
  }
  const broken: string[] = [];
  const bodies = new Map<string, string | null>();
  for (const link of links) {
    const [path, hash] = link.split('#');
    if (!bodies.has(path)) {
      const response = await page.request.get(path);
      bodies.set(path, response.ok() ? await response.text() : null);
    }
    const body = bodies.get(path);
    if (body == null || (hash && !body.includes(`id="${decodeURIComponent(hash)}"`))) broken.push(link);
  }
  expect(broken).toEqual([]);
});

// The playful headline once pushed these words off the page, and with them the search results.
test('the page still says what it is in the words people search for', async ({ page }) => {
  await page.goto('/')
  const words = ['self-hosted', 'workout tracker']
  const description = (await page.locator('meta[name="description"]').getAttribute('content')) ?? ''
  for (const text of [await page.title(), await page.locator('main, body').first().innerText()])
    for (const word of words) expect(text.toLowerCase()).toContain(word)
  for (const word of ['self-hosted', 'workout', 'nutrition', 'docker', 'open-source']) expect(description.toLowerCase()).toContain(word)
})
