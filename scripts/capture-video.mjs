#!/usr/bin/env node
// Records the product film (docs/media/tour-phone.{gif,mp4}: the README, and posts) from a
// running demo stack, the same one capture-screenshots.mjs uses (see capture-lib.mjs).
//
//   node scripts/capture-video.mjs --base http://localhost
//   node scripts/capture-video.mjs --base http://localhost --theme dark --ffmpeg /path/to/ffmpeg
//
// The calm screen first, then the numbers behind it: a set done, the plate sliding onto the
// bar, the bar full, the kettlebell at the finish, the week filled, then history, one
// exercise's bests, food and progress. It logs one workout and deletes it again.
// --formats takes jpg,mp4,webm,gif. Needs `ffmpeg` on PATH (or --ffmpeg).
//
// Frames come from Chromium's screencast (quality-95 JPEG, each with its own swap
// timestamp) rather than Playwright's recordVideo, which encodes real-time VP9 at a capped
// bitrate, tuned for speed rather than for text. Waits for the network, and the sets after
// the first exercise, are cut out of the timeline. A tap shows a ripple.
import { chromium } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { VIEWPORTS, ageWorkout, createApi, hideBanner, newSignedInPage, prepareDemo, workoutStep } from './capture-lib.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const { values: args } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost' },
    out: { type: 'string', default: resolve(root, 'docs/media') },
    theme: { type: 'string', default: 'light' },
    ffmpeg: { type: 'string', default: 'ffmpeg' },
    formats: { type: 'string', default: 'mp4,gif' },
    email: { type: 'string', default: 'demo@lyftr.local' },
    password: { type: 'string', default: 'password123' },
  },
})
const BASE = args.base.replace(/\/$/, '')
const suffix = args.theme === 'light' ? '' : `-${args.theme}`
const formats = new Set(args.formats.split(','))
mkdirSync(args.out, { recursive: true })

if (spawnSync(args.ffmpeg, ['-version']).status !== 0) {
  throw new Error(`ffmpeg not found at "${args.ffmpeg}": put it on PATH or pass --ffmpeg`)
}

const api = createApi(BASE)
const { token, program } = await prepareDemo(api, args)
const squat = program.days.flatMap((d) => d.exercises).find((e) => /squat/i.test(e.exercise?.name ?? ''))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── Overlay: the tap ripple ───────────────────────────────────────────────────
function installOverlay() {
  const style = document.createElement('style')
  style.textContent = `
    .tour-ripple { position: fixed; z-index: 2147483646; pointer-events: none; border-radius: 9999px;
      width: 44px; height: 44px; margin: -22px 0 0 -22px; background: rgba(8, 121, 144, 0.28);
      border: 2px solid rgba(8, 121, 144, 0.55); animation: tour-ripple 420ms ease-out forwards; }
    @keyframes tour-ripple { from { scale: 0.4; opacity: 1 } to { scale: 1.25; opacity: 0 } }
    * { caret-color: transparent !important; }`
  document.head.appendChild(style)
  window.__tourRipple = (x, y) => {
    const r = document.createElement('div')
    r.className = 'tour-ripple'
    r.style.left = `${x}px`
    r.style.top = `${y}px`
    document.body.appendChild(r)
    setTimeout(() => r.remove(), 500)
  }
}

// ── A take: one page, one screencast, a timeline with the waits cut out ───────
class Take {
  constructor(page) {
    this.page = page
    this.frames = []
    this.cuts = []
    this.inflight = new Set()
    this.lastNetwork = Date.now()
    const track = (r) => { this.inflight.add(r); this.lastNetwork = Date.now() }
    const done = (r) => { this.inflight.delete(r); this.lastNetwork = Date.now() }
    page.on('request', track)
    page.on('requestfinished', done)
    page.on('requestfailed', done)
  }

  async start() {
    this.cdp = await this.page.context().newCDPSession(this.page)
    this.cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      this.frames.push({ t: metadata.timestamp, data: Buffer.from(data, 'base64') })
      this.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95 })
    this.t0 = Date.now() / 1000
  }

  async stop() {
    this.t1 = Date.now() / 1000
    await this.cdp.send('Page.stopScreencast')
  }

  // Waits for the screen a tap asked for: the requests it starts, then fonts, images and
  // two painted frames. Callers run it inside offCamera, so the wait never reaches the video.
  async settle({ quiet = 250 } = {}) {
    const from = Date.now()
    await sleep(80) // let the tap's first request leave
    while (this.inflight.size || Date.now() - Math.max(this.lastNetwork, from) < quiet) {
      if (Date.now() - from > 15000) throw new Error(`network never went idle: ${[...this.inflight].map((r) => r.url()).join(', ')}`)
      await sleep(25)
    }
    await this.page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r })))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    })
  }

  // Runs `fn`, settles, and cuts all of it from the timeline: the video goes straight from
  // the last frame before to the settled screen after.
  async offCamera(fn = async () => {}) {
    const a = Date.now() / 1000
    await fn()
    await this.settle()
    this.cuts.push([a, Date.now() / 1000])
  }

  async hold(ms) { await sleep(ms) }

  // A tap where a thumb would land. The ripple starts a beat before the action, so the press
  // reads before the screen changes.
  async click(locator) {
    await locator.waitFor({ state: 'visible' })
    const b = await locator.boundingBox()
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
    await this.page.evaluate(([x, y]) => window.__tourRipple(x, y), [x, y])
    await sleep(170)
    await this.page.touchscreen.tap(x, y)
  }

  // A tap that changes screen: the wait for the new one is cut.
  async go(locator) {
    await this.click(locator)
    await this.offCamera()
  }

  // Frames on a timeline with every cut closed up. The screencast only sends a frame when
  // something repaints, so the last frame inside a cut is carried to the cut's end: it is
  // the settled screen, and may be the only frame of it there is.
  timeline() {
    const live = this.frames.filter((f) => f.t >= this.t0 - 0.05)
    const kept = live.filter((f) => !this.cuts.some(([a, b]) => f.t > a && f.t < b))
    for (const [a, b] of this.cuts) {
      const last = live.findLast((f) => f.t < b)
      if (last && last.t > a) kept.push({ t: b, data: last.data })
    }
    kept.sort((p, q) => p.t - q.t)
    const shift = (t) => t - this.cuts.filter(([, b]) => b <= t).reduce((n, [a, b]) => n + (b - a), 0)
    const out = kept.map((f) => ({ t: shift(f.t), data: f.data }))
    const end = shift(this.t1)
    return out.map((f, i) => ({ ...f, d: Math.max(0.001, (out[i + 1]?.t ?? end) - f.t) }))
  }
}

// ── The film ──────────────────────────────────────────────────────────────────
const tab = (page, name) => page.getByRole('link', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).last()

async function film(take, page) {
  await take.hold(1200)
  await take.click(page.getByRole('button', { name: /^Start / }).first())
  await take.offCamera()
  await take.hold(700)
  // The first exercise on camera: four plates, a bar full.
  for (let set = 0; set < 4; set++) {
    await take.click(workoutStep(page))
    await take.hold(set === 3 ? 1800 : 1100)
  }
  // The rest of the workout off camera, up to its last button.
  await take.offCamera(async () => {
    for (let i = 0; i < 60; i++) {
      await workoutStep(page).waitFor()
      if (/^Finish workout/.test(await workoutStep(page).innerText())) break
      await workoutStep(page).click()
      await sleep(350)
    }
    await ageWorkout(page)
    await sleep(1200)
  })
  await take.hold(500)
  await take.click(workoutStep(page))
  await take.hold(4000)
  await take.go(page.getByRole('button', { name: 'Done', exact: true }))
  await take.hold(1400)
  // The numbers behind it: what was lifted, and one exercise over time.
  await take.go(tab(page, 'Train'))
  await take.go(page.getByText('History', { exact: true }))
  await take.hold(1800)
  await take.offCamera(async () => {
    await page.goto(`${BASE}/workouts/exercise/${squat.exercise_id}`, { waitUntil: 'networkidle' })
    await page.evaluate(installOverlay)
    await sleep(1500)
  })
  await take.hold(2000)
  await take.offCamera(async () => {
    await page.goto(`${BASE}/nutrition`, { waitUntil: 'networkidle' })
    await page.evaluate(installOverlay)
    await sleep(1500)
  })
  await take.hold(1400)
  await take.go(tab(page, 'Progress'))
  await take.hold(2200)
}

// ── Encoding ──────────────────────────────────────────────────────────────────
function ffmpeg(...a) {
  const r = spawnSync(args.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] })
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${a.join(' ')}`)
}

const GIF_WIDTH = 320

function encode(name, timeline) {
  const dir = mkdtempSync(join(tmpdir(), 'lyftr-tour-'))
  try {
    const list = ['ffconcat version 1.0']
    timeline.forEach((f, i) => {
      const file = `f${String(i).padStart(5, '0')}.jpg`
      writeFileSync(join(dir, file), f.data)
      list.push(`file '${file}'`, `duration ${f.d.toFixed(4)}`)
    })
    list.push(list.at(-2)) // the concat demuxer drops the last entry's duration otherwise
    writeFileSync(join(dir, 'list.txt'), list.join('\n'))
    const input = ['-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt')]
    const out = (ext) => resolve(args.out, `${name}.${ext}`)

    const encoders = {
      jpg: () => ffmpeg('-i', join(dir, 'f00000.jpg'), '-q:v', '3', out('jpg')),
      mp4: () => ffmpeg(...input, '-vf', 'fps=30,scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '24',
        '-tune', 'animation', '-movflags', '+faststart', '-an', out('mp4')),
      webm: () => ffmpeg(...input, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libvpx-vp9', '-crf', '38', '-b:v', '0',
        '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', '-an', out('webm')),
      // One palette for the whole clip (the UI barely changes colour), and only the
      // changed rectangle stored per frame: static holds cost almost nothing.
      gif: () => ffmpeg(...input, '-vf', `fps=12,scale=${GIF_WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        '-loop', '0', out('gif')),
    }
    for (const [ext, run] of Object.entries(encoders)) {
      if (!formats.has(ext)) continue
      run()
      console.log(`  ${name}.${ext}  ${(statSync(out(ext)).size / 1024).toFixed(0)} KB`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ── Run ───────────────────────────────────────────────────────────────────────
// The device scale is the browser's too, so the screencast records the phone at 2x.
const browser = await chromium.launch({ args: [`--force-device-scale-factor=${VIEWPORTS.phone.deviceScaleFactor}`] })
const name = `tour-phone${suffix}`
const { ctx, page, problems } = await newSignedInPage(browser, { base: BASE, form: 'phone', theme: args.theme })
let failed = 0
try {
  await hideBanner(page)
  const take = new Take(page)
  await page.evaluate(installOverlay)
  await page.evaluate(() => document.activeElement?.blur())
  await take.settle({ quiet: 600 })
  await sleep(1500) // drawings finish their entrance before the first frame
  await take.start()
  await film(take, page)
  await take.stop()
  const [logged] = await api('workouts?limit=1', { token })
  await api(`workouts/${logged.id}`, { token, method: 'DELETE' })
  if (problems.length) throw new Error(problems.join('\n'))
  const timeline = take.timeline()
  const secs = timeline.reduce((n, f) => n + f.d, 0)
  console.log(`${name}: ${timeline.length} frames, ${secs.toFixed(1)} s, ${take.cuts.length} cut(s)`)
  encode(name, timeline)
} catch (e) {
  failed++
  console.error(`FAIL ${name}: ${String(e.message ?? e).split('\n').slice(0, 4).join(' | ')}`)
}
await ctx.close()
await browser.close()
process.exit(failed ? 1 : 0)
