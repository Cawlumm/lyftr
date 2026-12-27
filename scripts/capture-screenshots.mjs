#!/usr/bin/env node
// Regenerates docs/media/screens/*.webp (the README's pictures; the website takes the same
// files) from a running Lyftr stack, so a refresh is a command rather than an afternoon.
//
// Needs: a demo stack (see capture-lib.mjs) serving the web export with /api proxied to the
// backend, `npm install` at the repo root (for @playwright/test) and in `site/` (for sharp).
//
//   node scripts/capture-screenshots.mjs --base http://localhost
//   node scripts/capture-screenshots.mjs --base http://localhost --only home,food
//
// It logs one workout per theme and deletes it again. Phone is 390x844 at 2x, desktop
// 1280x800 at 1.25x, both light and dark. The film comes from capture-video.mjs.
import { chromium } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ageWorkout, createApi, hideBanner, newSignedInPage, prepareDemo, workoutStep } from './capture-lib.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sharp = createRequire(resolve(root, 'site/package.json'))('sharp')

const { values: args } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost' },
    out: { type: 'string', default: resolve(root, 'docs/media/screens') },
    only: { type: 'string' },
    email: { type: 'string', default: 'demo@lyftr.local' },
    password: { type: 'string', default: 'password123' },
  },
})
const BASE = args.base.replace(/\/$/, '')
const only = args.only ? new Set(args.only.split(',')) : null
mkdirSync(args.out, { recursive: true })

const api = createApi(BASE)
const { token, program } = await prepareDemo(api, args)
const squat = program.days.flatMap((d) => d.exercises).find((e) => /squat/i.test(e.exercise?.name ?? ''))

async function shot(page, name, form, theme) {
  if (only && !only.has(name)) return
  await page.evaluate(() => document.activeElement?.blur())
  if (form === 'desktop') await page.mouse.move(2, 2)
  const file = `${name}-${form}-${theme}.webp`
  writeFileSync(resolve(args.out, file), await sharp(await page.screenshot()).webp({ quality: 84, effort: 6 }).toBuffer())
  console.log(`ok   ${file}`)
}

const PAGES = [
  ['food', '/nutrition'],
  ['progress', '/progress'],
  ['weight', '/weight'],
  ['program', `/programs/${program.id}`],
  ['history', '/workouts?tab=history'],
  ['exercise', `/workouts/exercise/${squat?.exercise_id}`],
  ['year', '/year-review'],
]

let failed = 0
const browser = await chromium.launch()
for (const theme of ['light', 'dark']) {
  for (const form of ['phone', 'desktop']) {
    const { ctx, page, problems } = await newSignedInPage(browser, { base: BASE, form, theme })
    try {
      await hideBanner(page)
      await page.waitForTimeout(1800)
      await shot(page, 'home', form, theme)
      for (const [name, path] of PAGES) {
        await page.goto(BASE + path, { waitUntil: 'networkidle' })
        // History is a segment of Train, not every build takes it from the address.
        if (name === 'history') await page.getByText('History', { exact: true }).click()
        await page.waitForTimeout(2000)
        await shot(page, name, form, theme)
      }
      if (form === 'phone') {
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
        await page.getByRole('button', { name: /^Start / }).first().click()
        await page.waitForURL(/\/workouts\/active/)
        for (let done = 0; done < 60 && page.url().includes('/workouts/active'); done++) {
          await workoutStep(page).waitFor()
          // Two sets in: two plates on the bar, the rest timer running.
          if (done === 2) {
            await page.waitForTimeout(1500)
            await shot(page, 'workout', form, theme)
          }
          const last = /^Finish workout/.test(await workoutStep(page).innerText())
          if (last) await ageWorkout(page)
          await workoutStep(page).click()
          await page.waitForTimeout(last ? 4000 : 500)
        }
        await shot(page, 'finish', form, theme)
        const [logged] = await api('workouts?limit=1', { token })
        await api(`workouts/${logged.id}`, { token, method: 'DELETE' })
      }
      if (problems.length) throw new Error(problems.join('\n'))
    } catch (e) {
      failed++
      console.error(`FAIL ${form} ${theme}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' | ')}`)
    }
    await ctx.close()
  }
}
await browser.close()
process.exit(failed ? 1 : 0)
